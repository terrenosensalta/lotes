// Textos que manda el bot. Salen de las respuestas rápidas que Ale aprobó
// en WhatsApp Business (30/11/2026). Reglas de Ale: sin links, sin horario
// de atención, sin mencionar escritura, sin servicios de Aldea.
// Si cambia un precio, se cambia acá y en ningún otro lado.

export const FINANCIACION =
  "Entregando un 40% de anticipo, el saldo lo podés pagar en cuotas desde USD 300.";

export const TEXTOS = {
  hola:
    "¡Hola! 👋 Gracias por escribir a Terrenos en Salta. Tenemos 3 barrios cerca de la ciudad:\n" +
    "🌄 *Cerro Varnet* (Vaqueros, 20 min): lotes desde USD 12.500\n" +
    "🌳 *Aldea Vaquereña* (Vaqueros, 20 min): lotes desde USD 15.000\n" +
    "🌊 *Puma Piedra* (La Caldera, 40 min): lotes de 1.000 m² a USD 17.000\n" +
    `${FINANCIACION} ¿Cuál te interesa?`,

  varnet:
    "🌄 *Cerro Varnet* · Vaqueros, a 20 min de Salta. Barrio abierto, sin reglamento de construcción, en los cerros y con vista al valle. Red de agua, calles enripiadas, monte y senderos.\n" +
    "• 500 m²: USD 12.500\n" +
    "• 1.000 m²: USD 17.000\n" +
    `💵 ${FINANCIACION} ¿Coordinamos una visita para conocerlo?`,

  aldea:
    "🌳 *Aldea Vaquereña* · Vaqueros, a 20 min de Salta. Barrio abierto, sin reglamento de construcción, en un bosque nativo de nogales con sombra natural. Ideal para los amantes de la naturaleza.\n" +
    "• Lotes de 500 a 1.030 m², desde USD 15.000\n" +
    `💵 ${FINANCIACION} ¿Coordinamos una visita para conocerla?`,

  puma:
    "🌊 *Puma Piedra* · La Caldera, a 40 min de Salta. Lotes de 1.000 m² con vista al Dique Campo Alegre, red de agua y acceso privado.\n" +
    "• USD 17.000\n" +
    `💵 ${FINANCIACION} ¿Coordinamos una visita para conocerlo?`,

  cuotas:
    `💵 Financiamos directo con nosotros, sin banco. ${FINANCIACION} ¿Para qué barrio querés que te arme el plan?`,

  pesos:
    "Los precios están en dólares, pero podés pagar en pesos al valor del dólar billete del día de pago. 🙂",

  abierto:
    "Cerro Varnet y Aldea Vaquereña son barrios abiertos, sin reglamento de construcción: construís a tu gusto. Ideales para los amantes de la naturaleza. 🌿",

  distancia:
    "📍 Cerro Varnet y Aldea Vaquereña están en Vaqueros, a unos 20 minutos de Salta Capital. Puma Piedra está en La Caldera, a unos 40 minutos, frente al Dique Campo Alegre. Cuando coordinemos la visita te paso la ubicación exacta.",

  gracias: "¡Gracias por tu consulta! 🙌 Cualquier duda, escribinos por acá.",

  // Textos nuevos (no estaban en las respuestas rápidas): los tiene que aprobar Ale.
  derivarVisita:
    "¡Buenísimo! 🙌 Para coordinar la visita te va a escribir Alejandro, así acuerdan el día que te quede cómodo.",
  derivar:
    "¡Gracias! Esa consulta te la responde Alejandro en persona: te va a escribir por WhatsApp en un rato.",
} as const;

export type ClaveTexto = keyof typeof TEXTOS;
