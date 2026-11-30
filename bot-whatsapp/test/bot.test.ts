// Pruebas sin internet: node --test bot-whatsapp/test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Conversacion, conversacionNueva, decidir, leerComando, textoPermitido } from "../supabase/functions/whatsapp-bot/motor.ts";
import { TEXTOS } from "../supabase/functions/whatsapp-bot/textos.ts";
import { type Almacen, type Config, procesarWebhook } from "../supabase/functions/whatsapp-bot/procesar.ts";
import { firmaValida } from "../supabase/functions/whatsapp-bot/firma.ts";

const nueva = () => conversacionNueva("5493870000000", "Prueba");
const txt = (texto: string) => ({ tipo: "text", texto, desdeAnuncio: true });

// Mensajes reales de los chats de anuncios (30/11/2026) → qué debería hacer el bot.
const CASOS: Array<[string, string[] | "derivar" | "derivarVisita"]> = [
  ["Quiero info de Cerro Varnet (Vaqueros)", ["varnet"]],
  ["Vaqueros", ["aldea"]],
  ["Me gustaría en vaqueros", ["aldea"]],
  ["Quiero info de Puma Piedra (La Caldera)", ["puma"]],
  ["¡Hola! Quiero más información", ["hola"]],
  ["Hola", ["hola"]],
  ["El barrio cerrado... Yo busco barrio abierto", ["abierto"]],
  ["Me gustan los lotes tipo chacras en el cerro", ["varnet"]],
  ["Tenés renders?", "derivar"],
  ["Me gustaría saber más sobre la financiación", ["cuotas"]],
  ["Info", ["hola"]],
  ["dónde está la oficina?", ["distancia"]],
  ["se puede pagar en pesos?", ["pesos"]],
  ["cuanto sale el lote en aldea?", ["aldea"]],
  ["quiero ir a verlo el sábado", "derivarVisita"],
  ["podemos coordinar una visita?", "derivarVisita"],
  ["tiene escritura?", "derivar"],
  ["tiene luz y gas?", "derivar"],
  ["si pago de contado cuánto me queda?", "derivar"],
  ["acepta permuta por un auto?", "derivar"],
  ["me podés llamar?", "derivar"],
  ["mi primo tiene un caballo", "derivar"],
  ["Cerro Varnet o Aldea, cuál me conviene?", ["hola"]],
];

for (const [mensaje, esperado] of CASOS) {
  test(`«${mensaje}»`, () => {
    const d = decidir(nueva(), txt(mensaje));
    if (Array.isArray(esperado)) {
      assert.deepEqual(d.respuestas, esperado);
      assert.equal(d.derivar, null);
      assert.equal(d.conversacion.estado, "bot");
    } else {
      assert.deepEqual(d.respuestas, [esperado]);
      assert.ok(d.derivar);
      assert.equal(d.conversacion.estado, "humano");
    }
  });
}

test("barrio + financiación en el mismo mensaje manda los dos textos", () => {
  const d = decidir(nueva(), txt("info de puma piedra y las cuotas"));
  assert.deepEqual(d.respuestas, ["puma", "cuotas"]);
});

test("audio o foto: deriva", () => {
  const d = decidir(nueva(), { tipo: "audio", texto: "", desdeAnuncio: true });
  assert.ok(d.derivar);
  assert.equal(d.conversacion.estado, "humano");
});

test("no repite un texto: si pregunta lo mismo, deriva", () => {
  const a = decidir(nueva(), txt("cuotas?"));
  const b = decidir(a.conversacion, txt("y la financiación?"));
  assert.ok(b.derivar);
});

test("un 'ok' se agradece una vez y después silencio", () => {
  const a = decidir(nueva(), txt("ok gracias"));
  assert.deepEqual(a.respuestas, ["gracias"]);
  const b = decidir(a.conversacion, txt("dale"));
  assert.deepEqual(b.respuestas, []);
  assert.equal(b.derivar, null);
});

test("cuando Ale la toma, el bot se calla", () => {
  const conv: Conversacion = { ...nueva(), estado: "humano" };
  const d = decidir(conv, txt("hola"));
  assert.deepEqual(d.respuestas, []);
  assert.equal(d.derivar, null);
});

test("tope de respuestas automáticas", () => {
  let c = nueva();
  for (const m of ["hola", "varnet", "aldea", "puma", "cuotas"]) c = decidir(c, txt(m)).conversacion;
  assert.equal(c.respuestasBot, 5);
  assert.ok(decidir(c, txt("en pesos?")).derivar);
});

test("solo anuncios: si no vino de un anuncio, deriva sin contestar", () => {
  const d = decidir(nueva(), { tipo: "text", texto: "hola", desdeAnuncio: false }, { soloAnuncios: true });
  assert.deepEqual(d.respuestas, []);
  assert.ok(d.derivar);
});

test("ningún texto del bot tiene links, horario, escritura ni servicios", () => {
  for (const [clave, t] of Object.entries(TEXTOS)) assert.ok(textoPermitido(t), clave);
  assert.equal(textoPermitido("mirá https://terrenosensalta.ar"), false);
  assert.equal(textoPermitido("tiene escritura"), false);
});

test("comandos de Ale", () => {
  assert.deepEqual(leerComando("Pendientes"), { tipo: "pendientes" });
  assert.deepEqual(leerComando("listo 549 387 474 8623"), { tipo: "listo", numero: "5493874748623" });
  assert.deepEqual(leerComando("bot 5493874748623"), { tipo: "bot", numero: "5493874748623" });
  assert.deepEqual(leerComando("pausa"), { tipo: "pausa" });
  assert.deepEqual(leerComando("qué hago?"), { tipo: "ayuda" });
});

// ---- Flujo completo con base de datos y WhatsApp falsos ----

function falsos(cfgExtra: Partial<Config> = {}) {
  const convs = new Map<string, Conversacion>();
  const procesados = new Set<string>();
  const config = new Map<string, string>();
  const mensajes: Array<{ waId: string; direccion: string; texto: string }> = [];
  const enviados: Array<{ a: string; texto: string }> = [];
  let reloj = 1_000_000;
  const db: Almacen = {
    async marcarProcesado(id) {
      if (procesados.has(id)) return false;
      procesados.add(id);
      return true;
    },
    async leerConversacion(w) {
      return convs.get(w) ?? null;
    },
    async guardarConversacion(c) {
      convs.set(c.waId, structuredClone(c));
    },
    async guardarMensaje(m) {
      mensajes.push(m);
    },
    async pendientes() {
      return [...convs.values()].filter((c) => c.estado === "humano" && c.motivo).map((c) => ({
        ...c,
        ultimo: mensajes.filter((m) => m.waId === c.waId && m.direccion === "entrante").at(-1)?.texto ?? "",
      }));
    },
    async leerConfig(k) {
      return config.get(k) ?? null;
    },
    async guardarConfig(k, v) {
      config.set(k, v);
    },
  };
  const wa = { async texto(a: string, texto: string) { enviados.push({ a, texto }); } };
  const cfg: Config = {
    adminNumero: "5493875000000",
    modo: "activo",
    numerosPrueba: [],
    soloAnuncios: false,
    ahora: () => reloj,
    ...cfgExtra,
  };
  const avanzar = (ms: number) => { reloj += ms; };
  return { db, wa, cfg, convs, enviados, avanzar };
}

let n = 0;
const webhook = (from: string, texto: string, extra: object = {}) => ({
  entry: [{ changes: [{ value: {
    contacts: [{ wa_id: from, profile: { name: "Cliente" } }],
    messages: [{ id: `wamid.${++n}`, from, type: "text", text: { body: texto }, ...extra }],
  } }] }],
});

test("flujo: cliente pregunta, pide visita, Ale recibe aviso y responde 'pendientes'", async () => {
  const f = falsos();
  // Ale le escribe al bot (abre la ventana gratis de 24 h para avisos).
  await procesarWebhook(webhook("5493875000000", "hola"), f.db, f.wa, f.cfg);
  f.enviados.length = 0;

  await procesarWebhook(webhook("5493874748623", "Quiero info de Cerro Varnet (Vaqueros)", { referral: { source_type: "ad" } }), f.db, f.wa, f.cfg);
  assert.equal(f.enviados.length, 1);
  assert.equal(f.enviados[0].texto, TEXTOS.varnet);

  await procesarWebhook(webhook("5493874748623", "Dale, quiero ir a conocerlo"), f.db, f.wa, f.cfg);
  assert.equal(f.enviados[1].texto, TEXTOS.derivarVisita);
  assert.equal(f.enviados[2].a, "5493875000000");
  assert.match(f.enviados[2].texto, /Cliente para atender/);
  assert.match(f.enviados[2].texto, /pidió una visita/);

  // El cliente sigue escribiendo: el bot no contesta más.
  await procesarWebhook(webhook("5493874748623", "hola?"), f.db, f.wa, f.cfg);
  assert.equal(f.enviados.length, 3);

  await procesarWebhook(webhook("5493875000000", "pendientes"), f.db, f.wa, f.cfg);
  assert.match(f.enviados.at(-1)!.texto, /5493874748623/);

  await procesarWebhook(webhook("5493875000000", "listo 5493874748623"), f.db, f.wa, f.cfg);
  await procesarWebhook(webhook("5493875000000", "pendientes"), f.db, f.wa, f.cfg);
  assert.match(f.enviados.at(-1)!.texto, /No hay clientes esperando/);
});

test("sin ventana abierta con Ale no se le manda nada (no se paga), queda en pendientes", async () => {
  const f = falsos();
  await procesarWebhook(webhook("5493870000001", "tiene escritura?"), f.db, f.wa, f.cfg);
  assert.deepEqual(f.enviados.map((e) => e.a), ["5493870000001"]); // solo el aviso al cliente
  assert.equal(f.convs.get("5493870000001")?.estado, "humano");
});

test("la ventana de Ale vence a las 24 h", async () => {
  const f = falsos();
  await procesarWebhook(webhook("5493875000000", "hola"), f.db, f.wa, f.cfg);
  f.avanzar(25 * 60 * 60 * 1000);
  f.enviados.length = 0;
  await procesarWebhook(webhook("5493870000002", "me llamás?"), f.db, f.wa, f.cfg);
  assert.deepEqual(f.enviados.map((e) => e.a), ["5493870000002"]);
});

test("modo prueba: a clientes reales no se les contesta", async () => {
  const f = falsos({ modo: "prueba", numerosPrueba: ["5493879999999"] });
  await procesarWebhook(webhook("5493874748623", "hola"), f.db, f.wa, f.cfg);
  assert.equal(f.enviados.length, 0);
  await procesarWebhook(webhook("5493879999999", "hola"), f.db, f.wa, f.cfg);
  assert.equal(f.enviados.length, 1);
});

test("pausa global y mensajes repetidos", async () => {
  const f = falsos();
  await procesarWebhook(webhook("5493875000000", "pausa"), f.db, f.wa, f.cfg);
  f.enviados.length = 0;
  await procesarWebhook(webhook("5493870000003", "hola"), f.db, f.wa, f.cfg);
  assert.equal(f.enviados.length, 0);
  await procesarWebhook(webhook("5493875000000", "activar"), f.db, f.wa, f.cfg);
  f.enviados.length = 0;
  const w = webhook("5493870000003", "hola");
  await procesarWebhook(w, f.db, f.wa, f.cfg);
  await procesarWebhook(w, f.db, f.wa, f.cfg); // Meta reintenta el mismo
  assert.equal(f.enviados.length, 1);
});

test("firma del webhook", async () => {
  const { createHmac } = await import("node:crypto");
  const cuerpo = '{"a":1}';
  const ok = "sha256=" + createHmac("sha256", "secreto").update(cuerpo).digest("hex");
  assert.equal(await firmaValida(cuerpo, ok, "secreto"), true);
  assert.equal(await firmaValida(cuerpo, ok, "otro"), false);
  assert.equal(await firmaValida(cuerpo, null, "secreto"), false);
});
