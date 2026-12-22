-- ============================================================
-- 배재대 전공책 장터 — Supabase 스키마
-- 사용법: Supabase 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run
-- 주의: 지금은 닉네임 기반 프로토타입이라 anon 키로 읽기/쓰기를 허용합니다.
--       실제 서비스로 키울 때는 Supabase Auth(로그인)를 붙이고
--       아래 정책을 "본인 행만 수정"으로 조여야 합니다.
-- ============================================================

create extension if not exists pgcrypto;

-- 매물
create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  category text not null default '전공' check (category in ('전공','교양')),
  course text not null,
  title text not null,
  edition text,
  grade text check (grade in ('최상','상','중','하')),
  conditions text[] not null default '{}',
  description text default '',
  price integer not null check (price >= 0),
  list_price integer check (list_price is null or list_price >= 0),
  place text default '학생회관 1층 로비',
  seller_id text not null,
  seller_nickname text not null,
  seller_verified boolean not null default false,
  seller_rating numeric(2,1),
  status text not null default 'available' check (status in ('available','reserved','sold')),
  created_at timestamptz not null default now()
);

-- 구해요
create table if not exists public.wants (
  id uuid primary key default gen_random_uuid(),
  course text not null,
  title text not null,
  max_price integer check (max_price is null or max_price >= 0),
  note text default '',
  buyer_id text not null,
  buyer_nickname text not null,
  created_at timestamptz not null default now()
);

-- 거래 신청 (구매 신청 / 가격 제안 / 안전결제 모의 흐름)
create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  listing_title text,
  buyer_id text not null,
  buyer_nickname text not null,
  seller_id text not null,
  seller_nickname text not null,
  offer_price integer not null check (offer_price >= 0),
  status text not null default 'requested'
    check (status in ('requested','accepted','paid','dropped','completed','disputed','cancelled','refunded')),
  place text default '학생회관 1층 로비',
  drop_time text,
  drop_note text,
  drop_photo text, -- 작은 사진의 data URL (프로토타입용). 실서비스에서는 Storage 사용 권장
  review_rating integer check (review_rating is null or review_rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 거래 전용 채팅
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  sender_id text not null,
  sender_nickname text not null,
  body text not null check (char_length(body) between 1 and 1000),
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

-- 찜 (현재 앱은 localStorage에 저장하지만, 로그인 연동 시 이 테이블 사용)
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, listing_id)
);

create index if not exists listings_created_idx on public.listings (created_at desc);
create index if not exists listings_course_idx on public.listings (course);
create index if not exists requests_buyer_idx on public.requests (buyer_id);
create index if not exists requests_seller_idx on public.requests (seller_id);
create index if not exists messages_request_idx on public.messages (request_id, created_at);

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists requests_touch on public.requests;
create trigger requests_touch before update on public.requests
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------
-- RLS (Row Level Security)
-- 프로토타입: anon 키로 조회/등록/수정을 허용합니다.
-- 삭제는 막아 둡니다. 실서비스 전환 시 Auth 기반으로 교체하세요.
-- ------------------------------------------------------------
alter table public.listings  enable row level security;
alter table public.wants     enable row level security;
alter table public.requests  enable row level security;
alter table public.messages  enable row level security;
alter table public.favorites enable row level security;

drop policy if exists "listings read"   on public.listings;
drop policy if exists "listings insert" on public.listings;
drop policy if exists "listings update" on public.listings;
create policy "listings read"   on public.listings for select using (true);
create policy "listings insert" on public.listings for insert with check (true);
create policy "listings update" on public.listings for update using (true) with check (true);

drop policy if exists "wants read"   on public.wants;
drop policy if exists "wants insert" on public.wants;
create policy "wants read"   on public.wants for select using (true);
create policy "wants insert" on public.wants for insert with check (true);

drop policy if exists "requests read"   on public.requests;
drop policy if exists "requests insert" on public.requests;
drop policy if exists "requests update" on public.requests;
create policy "requests read"   on public.requests for select using (true);
create policy "requests insert" on public.requests for insert with check (true);
create policy "requests update" on public.requests for update using (true) with check (true);

drop policy if exists "messages read"   on public.messages;
drop policy if exists "messages insert" on public.messages;
create policy "messages read"   on public.messages for select using (true);
create policy "messages insert" on public.messages for insert with check (true);

drop policy if exists "favorites all" on public.favorites;
create policy "favorites all" on public.favorites for all using (true) with check (true);
