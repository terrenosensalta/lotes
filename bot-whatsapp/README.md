# Bot de WhatsApp de Terrenos en Salta

Responde solo a los chats que llegan de los anuncios, con los mismos textos de las
respuestas rápidas que aprobó Ale. Cuando el cliente pide una visita, un precio
cerrado, fotos, o pregunta algo fuera de guion, el bot le avisa a Ale y se calla en
ese chat.

**Costo: cero**, con estas condiciones:
- Funciona con la API oficial de WhatsApp (Cloud API). Contestar dentro de las 24 h
  desde el último mensaje del cliente es gratis, y quien llega por un anuncio
  Clic a WhatsApp abre 72 h gratis. El bot no usa plantillas pagas.
- No usa IA de pago: responde por palabras clave (`motor.ts`).
- Corre en una Edge Function de Supabase, plan gratis (500.000 llamadas por mes).
- Lo único que se paga es un chip para el número del bot, si no hay uno libre.

## Cómo decide

| El cliente escribe | El bot hace |
|---|---|
| Cerro Varnet, Aldea, Puma Piedra (o cerro, nogales, dique, La Caldera) | manda el texto del barrio |
| Vaqueros | manda Aldea Vaquereña (pedido de Ale) |
| hola, info, precio, lotes | manda el saludo con los 3 barrios |
| cuotas, financiación, anticipo | manda la financiación |
| pesos, dólar billete | manda el texto de pesos |
| abierto, cerrado, reglamento | manda el texto de barrios abiertos |
| dónde queda, distancia, oficina | manda las distancias |
| ok, gracias, dale | agradece una vez |
| visita, conocer, ir a ver, el sábado... | "te va a escribir Alejandro" y **avisa a Ale** |
| contado, descuento, permuta, escritura, servicios, fotos, llamame, reserva | "te responde Alejandro" y **avisa a Ale** |
| audio, foto, ubicación, algo que no entiende | igual: avisa a Ale |

Además, nunca repite un texto, contesta como mucho 5 veces por chat y tiene una
guardia que bloquea links, "horario", "escritura" y "servicios".

## Comandos de Ale

Ale le escribe al número del bot desde su número personal (`ADMIN_NUMERO`):

- `pendientes`: lista de clientes que esperan respuesta
- `listo 549387...`: marcar un cliente como atendido
- `bot 549387...`: que el bot vuelva a responderle a ese cliente
- `pausa` / `activar`: apagar o prender el bot para todos

**Avisos gratis:** WhatsApp solo deja que el bot le escriba gratis a Ale si Ale le
escribió al bot en las últimas 24 h. Por eso conviene mandarle al bot un "hola" (o
"pendientes") una vez por día. Si la ventana está cerrada, el aviso no se pierde:
aparece cuando Ale escribe `pendientes`.

## Puesta en marcha

### Lo que hace Ale (Meta pide los datos del titular)
1. Elegir el número del bot. Tiene que ser un número que **no** esté abierto en la app
   de WhatsApp (o borrarlo de la app). Puede ser +54 9 387 569-9340 si está libre.
2. En developers.facebook.com: crear una app tipo "Empresa", agregar el caso de uso
   WhatsApp y vincularla al portfolio "terrenosensalta.ar".
3. En WhatsApp → Configuración de la API: agregar el número, verificarlo por SMS y
   pedir el nombre visible "Terrenos en Salta".
4. En el portfolio: crear un usuario del sistema con permiso sobre la app y la cuenta de
   WhatsApp y generar un token permanente (`whatsapp_business_messaging`).
5. Pasar a quien lo instale: el token, el id del número, la clave secreta de la app y
   su número personal.

### Lo que hace Claude
1. Crear las tablas (`supabase/migrations/`) y publicar la función:
   `supabase functions deploy whatsapp-bot --no-verify-jwt`
2. Cargar los secretos: `WA_TOKEN`, `WA_PHONE_ID`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN`,
   `ADMIN_NUMERO`, `MODO=prueba`, `NUMEROS_PRUEBA=<número de Ale>`.
3. En la app de Meta → WhatsApp → Configuración: URL del webhook
   `https://<proyecto>.supabase.co/functions/v1/whatsapp-bot`, el mismo
   `WA_VERIFY_TOKEN`, y suscribirse a `messages`.
4. Probar desde el celular de Ale. En `MODO=prueba` el bot no le contesta a nadie más.
5. Con el OK de Ale: `MODO=activo` y cambiar el número de WhatsApp de la campaña.

## Pruebas

```
node --test bot-whatsapp/test/bot.test.ts
```

Incluye los mensajes reales de los chats de anuncios del 30/11/2026.
