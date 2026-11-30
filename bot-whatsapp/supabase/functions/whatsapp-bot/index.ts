// Webhook de WhatsApp Cloud API en una Supabase Edge Function (plan gratis).
//
// Variables (Supabase → Edge Functions → Secrets):
//   WA_TOKEN            token permanente del usuario del sistema (Meta)
//   WA_PHONE_ID         id del número del bot (Meta → WhatsApp → API Setup)
//   WA_APP_SECRET       clave secreta de la app de Meta (firma del webhook)
//   WA_VERIFY_TOKEN     palabra que inventás y pegás también en Meta
//   ADMIN_NUMERO        número de Ale que recibe avisos, solo dígitos
//   MODO                "prueba" (default) o "activo"
//   NUMEROS_PRUEBA      números separados por coma que el bot atiende en modo prueba
//   SOLO_ANUNCIOS       "si" para atender solo chats que llegan de un anuncio
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY las pone Supabase solo.

import { createClient } from "npm:@supabase/supabase-js@2";
import type { Conversacion } from "./motor.ts";
import { type Almacen, type Config, type Enviador, procesarWebhook } from "./procesar.ts";
import { firmaValida } from "./firma.ts";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const GRAPH = "https://graph.facebook.com/v23.0";

const sb = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

// deno-lint-ignore no-explicit-any
const aConv = (r: any): Conversacion => ({
  waId: r.wa_id,
  nombre: r.nombre,
  estado: r.estado,
  barrio: r.barrio,
  motivo: r.motivo,
  respuestasBot: r.respuestas_bot,
  textosEnviados: r.textos_enviados ?? [],
  desdeAnuncio: r.desde_anuncio,
});

const almacen: Almacen = {
  async marcarProcesado(id) {
    const { error } = await sb.from("bot_procesados").insert({ id });
    if (error?.code === "23505") return false; // ya estaba
    if (error) throw error;
    return true;
  },
  async leerConversacion(waId) {
    const { data, error } = await sb.from("bot_conversaciones").select("*").eq("wa_id", waId).maybeSingle();
    if (error) throw error;
    return data ? aConv(data) : null;
  },
  async guardarConversacion(c) {
    const { error } = await sb.from("bot_conversaciones").upsert({
      wa_id: c.waId,
      nombre: c.nombre,
      estado: c.estado,
      barrio: c.barrio,
      motivo: c.motivo,
      respuestas_bot: c.respuestasBot,
      textos_enviados: c.textosEnviados,
      desde_anuncio: c.desdeAnuncio,
      actualizado: new Date().toISOString(),
    });
    if (error) throw error;
  },
  async guardarMensaje(m) {
    const { error } = await sb.from("bot_mensajes").insert({
      wa_id: m.waId,
      direccion: m.direccion,
      tipo: m.tipo,
      texto: m.texto,
    });
    if (error) throw error;
  },
  async pendientes() {
    const { data, error } = await sb
      .from("bot_conversaciones")
      .select("*")
      .eq("estado", "humano")
      .not("motivo", "is", null)
      .order("actualizado", { ascending: false })
      .limit(10);
    if (error) throw error;
    const out = [];
    for (const r of data ?? []) {
      const { data: ult } = await sb
        .from("bot_mensajes")
        .select("texto,tipo")
        .eq("wa_id", r.wa_id)
        .eq("direccion", "entrante")
        .order("creado", { ascending: false })
        .limit(1)
        .maybeSingle();
      out.push({ ...aConv(r), ultimo: ult?.texto || `[${ult?.tipo ?? "?"}]` });
    }
    return out;
  },
  async leerConfig(clave) {
    const { data } = await sb.from("bot_config").select("valor").eq("clave", clave).maybeSingle();
    return data?.valor ?? null;
  },
  async guardarConfig(clave, valor) {
    const { error } = await sb.from("bot_config").upsert({ clave, valor });
    if (error) throw error;
  },
};

const enviador: Enviador = {
  async texto(waId, cuerpo) {
    const r = await fetch(`${GRAPH}/${env("WA_PHONE_ID")}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("WA_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: waId,
        type: "text",
        text: { body: cuerpo, preview_url: false },
      }),
    });
    if (!r.ok) console.error("WhatsApp rechazó el envío", r.status, await r.text());
  },
};

const config = (): Config => ({
  adminNumero: env("ADMIN_NUMERO").replace(/\D/g, ""),
  modo: env("MODO", "prueba") === "activo" ? "activo" : "prueba",
  numerosPrueba: env("NUMEROS_PRUEBA").split(",").map((s) => s.replace(/\D/g, "")).filter(Boolean),
  soloAnuncios: env("SOLO_ANUNCIOS") === "si",
  ahora: () => Date.now(),
});

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Meta verifica el webhook una vez con un GET.
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === env("WA_VERIFY_TOKEN") && env("WA_VERIFY_TOKEN") !== "";
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("no", { status: 403 });
  }
  if (req.method !== "POST") return new Response("no", { status: 405 });

  const crudo = await req.text();
  if (!(await firmaValida(crudo, req.headers.get("x-hub-signature-256"), env("WA_APP_SECRET")))) {
    return new Response("firma inválida", { status: 401 });
  }

  try {
    await procesarWebhook(JSON.parse(crudo), almacen, enviador, config());
  } catch (e) {
    console.error("Error procesando el webhook", e);
  }
  // Siempre 200: si no, Meta reintenta el mismo mensaje muchas veces.
  return new Response("ok");
});
