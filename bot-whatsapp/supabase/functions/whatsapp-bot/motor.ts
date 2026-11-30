// Motor de respuestas por reglas. No usa IA (costo cero) y no depende de
// Deno ni de Supabase, así se puede probar con Node.
//
// Idea: el bot solo contesta lo que ya está en las respuestas rápidas
// aprobadas por Ale. Todo lo demás (visitas, precio cerrado, descuentos,
// escritura, servicios, audios, fotos, preguntas raras) lo deriva a Ale y
// se calla en esa conversación hasta que Ale lo reactive.

import { type ClaveTexto, TEXTOS } from "./textos.ts";

export type Barrio = "varnet" | "aldea" | "puma";
export type Estado = "bot" | "humano";

export interface Conversacion {
  waId: string;
  nombre: string | null;
  estado: Estado;
  barrio: Barrio | null;
  motivo: string | null;
  respuestasBot: number;
  textosEnviados: ClaveTexto[];
  desdeAnuncio: boolean;
}

export interface Entrada {
  tipo: string; // "text", "audio", "image", "button", "interactive", ...
  texto: string; // vacío si no es texto
  desdeAnuncio: boolean; // el mensaje trae "referral" (clic en anuncio)
}

export interface Decision {
  respuestas: ClaveTexto[]; // textos a mandar, en orden
  derivar: string | null; // motivo para avisar a Ale, o null
  conversacion: Conversacion; // estado nuevo
}

// Tope de respuestas automáticas por conversación. Después, deriva a Ale.
export const MAX_RESPUESTAS = 5;

export function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // saca acentos
    .replace(/[^a-z0-9ñ%$ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const tiene = (t: string, re: RegExp) => re.test(t);

// Lo que el bot NO responde: va directo a Ale. El orden importa (el primero gana).
const DERIVAR: Array<[string, RegExp]> = [
  ["pidió una visita", /\b(visit\w*|recorr\w*|conocer(lo|la|los)?|ir a ver|pasar a ver|agend\w*|coordin\w*|turno|cuando (puedo|podemos) (ir|pasar)|el (sabado|domingo|lunes|martes|miercoles|jueves|viernes))\b/],
  ["quiere precio cerrado o descuento", /\b(contado|descuento\w*|rebaj\w*|oferta|negoci\w*|ultimo precio|precio final|mejor precio|permut\w*|canje|auto como parte|entreg\w* (un|mi) (auto|vehiculo|camioneta))\b/],
  ["preguntó por escritura o papeles", /\b(escritur\w*|papeles|titulo|boleto|posesion|loteo aprobado|catastro|abogad\w*|escriban\w*)\b/],
  ["preguntó por servicios", /\b(servicio\w*|luz|electricidad|gas|cloaca\w*|agua potable|internet|wifi|pozo)\b/],
  ["pidió fotos o videos", /\b(foto\w*|imagen\w*|render\w*|video\w*|plano\w*|mapa\w*|ubicacion exacta|google maps|pin)\b/],
  ["quiere hablar con una persona", /\b(llam\w*|telefono|celular|hablar con|persona|humano|asesor\w*|vendedor\w*|alejandro|ale)\b/],
  ["reserva o seña", /\b(reserv\w*|sena|señ\w*|pagar ya|comprar ya|lo quiero|me lo quedo|cbu|alias|transfer\w*)\b/],
  ["habló de un problema o reclamo", /\b(reclamo\w*|problema\w*|estafa\w*|denuncia\w*|devolu\w*|enojad\w*)\b/],
];

// Lo que el bot SÍ responde.
const BARRIOS: Array<[Barrio, RegExp]> = [
  ["varnet", /\b(varnet|cerro)\b/],
  ["aldea", /\b(aldea|vaquerena|vaqueraña|nogal\w*|bosque)\b/],
  ["puma", /\b(puma|piedra|caldera|dique|campo alegre)\b/],
];
// Pedido de Ale: si preguntan por Vaqueros, recomendar Aldea.
const VAQUEROS = /\bvaquero\w*\b/;

const TEMAS: Array<[ClaveTexto, RegExp]> = [
  ["cuotas", /\b(cuota\w*|financ\w*|anticipo|plan(es)? de pago|en pagos|sin banco)\b/],
  ["pesos", /\b(peso\w*|dolar(es)? billete|en ars)\b/],
  ["abierto", /\b(abierto|cerrado|reglamento|construir|construccion)\b/],
  ["distancia", /\b(donde (queda|esta|estan)|distancia|lejos|cerca|cuanto (se tarda|tarda|tardo)|minutos|km|kilometr\w*|oficina|ubicad\w*|ubicacion)\b/],
];

const GENERAL = /\b(info\w*|precio\w*|valor\w*|cuanto (sale|salen|cuesta|cuestan|esta|estan)|costo\w*|lote\w*|terreno\w*|medida\w*|m2|metros|mas datos|detalle\w*)\b/;
const SALUDO = /^(hola|buenas|buen dia|buenos dias|buenas tardes|buenas noches|hey|que tal)( \w+)?$/;
const GRACIAS = /^(ok\w*|oka|dale|gracias|muchas gracias|genial|perfecto|bueno|listo|joya|barbaro|excelente|buenisimo)( \w+)*$/;

function detectarBarrio(t: string): Barrio | null {
  const hallados = BARRIOS.filter(([, re]) => tiene(t, re)).map(([b]) => b);
  if (hallados.length === 1) return hallados[0];
  if (hallados.length === 0 && tiene(t, VAQUEROS)) return "aldea";
  return null; // ninguno o varios
}

function nombraVariosBarrios(t: string): boolean {
  return BARRIOS.filter(([, re]) => tiene(t, re)).length > 1;
}

export function conversacionNueva(waId: string, nombre: string | null): Conversacion {
  return {
    waId,
    nombre,
    estado: "bot",
    barrio: null,
    motivo: null,
    respuestasBot: 0,
    textosEnviados: [],
    desdeAnuncio: false,
  };
}

function derivar(conv: Conversacion, motivo: string, aviso: ClaveTexto | null): Decision {
  return {
    respuestas: aviso ? [aviso] : [],
    derivar: motivo,
    conversacion: { ...conv, estado: "humano", motivo, textosEnviados: aviso ? [...conv.textosEnviados, aviso] : conv.textosEnviados },
  };
}

export function decidir(convIn: Conversacion, e: Entrada, opciones: { soloAnuncios?: boolean } = {}): Decision {
  const conv: Conversacion = { ...convIn, desdeAnuncio: convIn.desdeAnuncio || e.desdeAnuncio };

  // Ale ya la tomó: el bot no habla.
  if (conv.estado === "humano") return { respuestas: [], derivar: null, conversacion: conv };

  // Opcional: atender solo a quienes llegaron por un anuncio.
  if (opciones.soloAnuncios && !conv.desdeAnuncio) return derivar(conv, "no llegó por un anuncio", null);

  // Audios, fotos, ubicaciones, stickers, etc.: el bot no los entiende.
  if (e.tipo !== "text" && e.tipo !== "button" && e.tipo !== "interactive") {
    return derivar(conv, `mandó un mensaje de tipo ${e.tipo}`, "derivar");
  }

  const t = normalizar(e.texto);
  if (!t) return derivar(conv, "mensaje vacío", "derivar");
  if (conv.respuestasBot >= MAX_RESPUESTAS) return derivar(conv, "la charla siguió después de varias respuestas", "derivar");

  for (const [motivo, re] of DERIVAR) {
    if (tiene(t, re)) return derivar(conv, motivo, motivo === "pidió una visita" ? "derivarVisita" : "derivar");
  }

  const respuestas: ClaveTexto[] = [];
  const barrio = detectarBarrio(t);
  if (barrio) {
    conv.barrio = barrio;
    respuestas.push(barrio);
  } else if (nombraVariosBarrios(t)) {
    respuestas.push("hola");
  }
  for (const [clave, re] of TEMAS) if (tiene(t, re)) respuestas.push(clave);

  if (respuestas.length === 0) {
    if (tiene(t, GENERAL)) respuestas.push(conv.barrio ?? "hola");
    else if (SALUDO.test(t)) respuestas.push("hola");
    else if (GRACIAS.test(t)) {
      // Un "ok" o "gracias" no merece derivar ni repetir: se agradece una sola vez.
      if (conv.textosEnviados.includes("gracias")) return { respuestas: [], derivar: null, conversacion: conv };
      respuestas.push("gracias");
    }
  }

  // Fuera de guion: Ale.
  if (respuestas.length === 0) return derivar(conv, "hizo una pregunta que el bot no sabe responder", "derivar");

  // No repetir textos ya enviados. Si todo era repetido, la persona necesita a Ale.
  const nuevas = [...new Set(respuestas)].filter((r) => !conv.textosEnviados.includes(r));
  if (nuevas.length === 0) return derivar(conv, "repitió una pregunta ya respondida", "derivar");

  return {
    respuestas: nuevas,
    derivar: null,
    conversacion: {
      ...conv,
      respuestasBot: conv.respuestasBot + 1,
      textosEnviados: [...conv.textosEnviados, ...nuevas],
    },
  };
}

// Guardia final: ningún texto que salga del bot puede tener links, horario
// o escritura. Si algún día alguien edita textos.ts y se olvida, esto frena.
const PROHIBIDO = /(https?:\/\/|www\.|\.com\b|\.ar\b|wa\.me|horario|escritur|servicios)/i;
export function textoPermitido(texto: string): boolean {
  return !PROHIBIDO.test(texto);
}

// ---------- Comandos de Ale (desde su número personal) ----------

export type Comando =
  | { tipo: "pendientes" }
  | { tipo: "listo"; numero: string }
  | { tipo: "bot"; numero: string }
  | { tipo: "pausa" }
  | { tipo: "activar" }
  | { tipo: "ayuda" };

export function leerComando(texto: string): Comando {
  const t = normalizar(texto);
  const num = (t.match(/\d[\d ]{7,}/)?.[0] ?? "").replace(/\s/g, "");
  if (/^(pendientes?|avisos?|p)$/.test(t)) return { tipo: "pendientes" };
  if (/^(listo|atendido|ok)\b/.test(t) && num) return { tipo: "listo", numero: num };
  if (/^(bot|reactivar|volver)\b/.test(t) && num) return { tipo: "bot", numero: num };
  if (/^(pausa|pausar|apagar|stop)$/.test(t)) return { tipo: "pausa" };
  if (/^(activar|prender|encender|seguir)$/.test(t)) return { tipo: "activar" };
  return { tipo: "ayuda" };
}

export const AYUDA_ADMIN =
  "🤖 Comandos del bot:\n" +
  "• *pendientes*: clientes que esperan tu respuesta\n" +
  "• *listo 549387...*: marcar uno como atendido\n" +
  "• *bot 549387...*: que el bot vuelva a responder a ese cliente\n" +
  "• *pausa* / *activar*: apagar o prender el bot para todos";

export function avisoParaAle(c: { waId: string; nombre: string | null; barrio: string | null; motivo: string | null }, ultimo: string): string {
  return (
    "🔔 *Cliente para atender*\n" +
    `Nombre: ${c.nombre ?? "sin nombre"}\n` +
    `Número: +${c.waId}\n` +
    (c.barrio ? `Barrio: ${c.barrio}\n` : "") +
    `Motivo: ${c.motivo ?? "-"}\n` +
    `Último mensaje: «${ultimo.slice(0, 200)}»\n` +
    `Escribile: https://wa.me/${c.waId}`
  );
}
