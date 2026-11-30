// Recibe el JSON del webhook de WhatsApp y hace todo el trabajo:
// guarda, decide, responde y avisa a Ale. Las dependencias (base de datos y
// envío) se pasan como parámetros para poder probarlo sin internet.

import {
  avisoParaAle,
  AYUDA_ADMIN,
  type Conversacion,
  conversacionNueva,
  decidir,
  leerComando,
  textoPermitido,
} from "./motor.ts";
import { TEXTOS } from "./textos.ts";

export interface Almacen {
  /** Guarda el id del mensaje. Devuelve false si ya estaba (WhatsApp reintenta). */
  marcarProcesado(idMensaje: string): Promise<boolean>;
  leerConversacion(waId: string): Promise<Conversacion | null>;
  guardarConversacion(c: Conversacion): Promise<void>;
  guardarMensaje(m: { waId: string; direccion: "entrante" | "saliente"; tipo: string; texto: string }): Promise<void>;
  pendientes(): Promise<Array<Conversacion & { ultimo: string }>>;
  leerConfig(clave: string): Promise<string | null>;
  guardarConfig(clave: string, valor: string): Promise<void>;
}

export interface Enviador {
  texto(waId: string, cuerpo: string): Promise<void>;
}

export interface Config {
  adminNumero: string; // número de Ale, solo dígitos (ej. 5493875...)
  modo: "prueba" | "activo";
  numerosPrueba: string[]; // en modo prueba, el bot solo contesta a estos
  soloAnuncios: boolean;
  ahora: () => number;
}

const VENTANA_MS = 24 * 60 * 60 * 1000;

// deno-lint-ignore no-explicit-any
type Json = any;

export async function procesarWebhook(body: Json, db: Almacen, wa: Enviador, cfg: Config): Promise<void> {
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      const value = change?.value;
      if (!value?.messages) continue; // estados de entrega, etc.
      const nombres = new Map<string, string>();
      for (const c of value.contacts ?? []) nombres.set(c.wa_id, c.profile?.name ?? null);
      for (const m of value.messages) {
        await procesarMensaje(m, nombres.get(m.from) ?? null, db, wa, cfg);
      }
    }
  }
}

function textoDe(m: Json): string {
  if (m.type === "text") return m.text?.body ?? "";
  if (m.type === "button") return m.button?.text ?? "";
  if (m.type === "interactive") return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? "";
  return "";
}

async function procesarMensaje(m: Json, nombre: string | null, db: Almacen, wa: Enviador, cfg: Config) {
  if (!m?.id || !m?.from) return;
  if (!(await db.marcarProcesado(m.id))) return; // duplicado

  const waId: string = m.from;
  const texto = textoDe(m);
  await db.guardarMensaje({ waId, direccion: "entrante", tipo: m.type, texto });

  if (waId === cfg.adminNumero) return atenderAdmin(texto, db, wa, cfg);

  const enviar = async (cuerpo: string) => {
    if (!textoPermitido(cuerpo)) throw new Error("Texto bloqueado por la guardia: " + cuerpo.slice(0, 60));
    await wa.texto(waId, cuerpo);
    await db.guardarMensaje({ waId, direccion: "saliente", tipo: "text", texto: cuerpo });
  };

  const previa = (await db.leerConversacion(waId)) ?? conversacionNueva(waId, nombre);
  if (nombre && !previa.nombre) previa.nombre = nombre;

  // En modo prueba, a los clientes reales no se les contesta nada.
  const puedeResponder = cfg.modo === "activo" || cfg.numerosPrueba.includes(waId);
  const pausado = (await db.leerConfig("pausado")) === "si";

  if (!puedeResponder || pausado) {
    await db.guardarConversacion({ ...previa, desdeAnuncio: previa.desdeAnuncio || !!m.referral });
    return;
  }

  const d = decidir(previa, { tipo: m.type, texto, desdeAnuncio: !!m.referral }, { soloAnuncios: cfg.soloAnuncios });
  await db.guardarConversacion(d.conversacion);
  for (const clave of d.respuestas) await enviar(TEXTOS[clave]);
  if (d.derivar) await avisarAle(d.conversacion, texto || `[${m.type}]`, db, wa, cfg);
}

async function ventanaAdminAbierta(db: Almacen, cfg: Config): Promise<boolean> {
  const guardado = await db.leerConfig("admin_ultimo_mensaje");
  if (!guardado) return false;
  const ultimo = Number(guardado);
  return cfg.ahora() - ultimo < VENTANA_MS - 5 * 60 * 1000;
}

// Avisar a Ale sin pagar: WhatsApp solo deja mandar texto libre gratis si
// Ale le escribió al bot en las últimas 24 h. Si no, el aviso queda en la
// lista de pendientes y le llega la próxima vez que Ale escriba.
async function avisarAle(c: Conversacion, ultimo: string, db: Almacen, wa: Enviador, cfg: Config) {
  if (!cfg.adminNumero) return;
  if (await ventanaAdminAbierta(db, cfg)) await wa.texto(cfg.adminNumero, avisoParaAle(c, ultimo));
}

async function atenderAdmin(texto: string, db: Almacen, wa: Enviador, cfg: Config) {
  await db.guardarConfig("admin_ultimo_mensaje", String(cfg.ahora()));
  const cmd = leerComando(texto);
  const responder = (s: string) => wa.texto(cfg.adminNumero, s);

  switch (cmd.tipo) {
    case "pausa":
      await db.guardarConfig("pausado", "si");
      return responder("⏸️ Bot en pausa: no responde a nadie hasta que escribas *activar*.");
    case "activar":
      await db.guardarConfig("pausado", "no");
      return responder("▶️ Bot activo de nuevo.");
    case "listo":
    case "bot": {
      const c = await db.leerConversacion(cmd.numero);
      if (!c) return responder(`No encuentro el número ${cmd.numero}. Escribí *pendientes* para ver la lista.`);
      if (cmd.tipo === "bot") {
        await db.guardarConversacion({ ...c, estado: "bot", motivo: null, respuestasBot: 0 });
        return responder(`🤖 El bot vuelve a responderle a +${c.waId}.`);
      }
      await db.guardarConversacion({ ...c, motivo: null }); // sigue en manos de Ale, sale de pendientes
      return responder(`✅ +${c.waId} marcado como atendido. El bot no le escribe más.`);
    }
    case "pendientes":
    case "ayuda": {
      const lista = await db.pendientes();
      const cuerpo = lista.length === 0
        ? "No hay clientes esperando. 👌"
        : lista.slice(0, 10).map((c) => avisoParaAle(c, c.ultimo)).join("\n\n");
      if (cmd.tipo === "ayuda") await responder(AYUDA_ADMIN);
      return responder(cuerpo);
    }
  }
}
