-- Tablas del bot de WhatsApp. Solo las usa la Edge Function con la clave de
-- servicio: RLS activado y sin políticas, así nadie más puede leerlas.

create table if not exists public.bot_conversaciones (
  wa_id text primary key,
  nombre text,
  estado text not null default 'bot' check (estado in ('bot', 'humano')),
  barrio text,
  motivo text,                      -- con valor = Ale tiene que atenderlo
  respuestas_bot integer not null default 0,
  textos_enviados text[] not null default '{}',
  desde_anuncio boolean not null default false,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

create table if not exists public.bot_mensajes (
  id bigint generated always as identity primary key,
  wa_id text not null,
  direccion text not null check (direccion in ('entrante', 'saliente')),
  tipo text not null,
  texto text not null default '',
  creado timestamptz not null default now()
);
create index if not exists bot_mensajes_wa_id_creado on public.bot_mensajes (wa_id, creado desc);
create index if not exists bot_conversaciones_pendientes on public.bot_conversaciones (actualizado desc)
  where estado = 'humano' and motivo is not null;

-- Ids de mensajes ya procesados (WhatsApp a veces manda el mismo dos veces).
create table if not exists public.bot_procesados (
  id text primary key,
  creado timestamptz not null default now()
);

create table if not exists public.bot_config (
  clave text primary key,
  valor text not null
);

alter table public.bot_conversaciones enable row level security;
alter table public.bot_mensajes enable row level security;
alter table public.bot_procesados enable row level security;
alter table public.bot_config enable row level security;
