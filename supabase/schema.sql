-- ============================================================
-- 배재북장 — Supabase 스키마
-- 사용법: Supabase 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run
-- 이미 예전 스키마를 실행했어도 안전합니다 (없는 테이블/컬럼만 추가).
--
-- 가입: 이메일은 받지 않습니다. 온보딩에서 닉네임·학과·학년·전화번호를
--       적어 profiles에 저장합니다 (인증번호 없음).
--       전화번호는 거래방에서만 상대에게 보여주는 용도입니다.
--
-- 주의: 아래 RLS 정책은 친구들끼리 테스트하는 프로토타입용으로
--       anon 키 읽기/쓰기를 허용합니다. 공개 서비스로 키울 때는
--       auth.uid() 기준으로 "본인 행만 수정/삭제"로 조여야 합니다.
-- ============================================================

create extension if not exists pgcrypto;

-- 프로필 (온보딩에서 입력: 닉네임·학과·학년·전화번호. email은 예전 데이터 호환용)
create table if not exists public.profiles (
  id text primary key,              -- 브라우저에서 만든 사용자 id
  email text,
  phone text default '',            -- 거래방에서만 상대에게 표시
  nickname text not null,
  dept text default '',
  grade_year text default '',
  interests text[] not null default '{}',
  verified boolean not null default false,  -- (레거시, 더 이상 사용하지 않음)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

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
  place text default '백산관 1층 로비',
  photo_url text,                   -- 실물 사진 (압축된 data URL 또는 Storage URL)
  cover_url text,                   -- 출판사 표지 이미지 URL (선택)
  publisher text default '',        -- 출판사 (선택, 표지 자동 찾기용)
  is_example boolean not null default false,
  seller_id text not null,
  seller_nickname text not null,
  seller_dept text default '',
  seller_grade text default '',
  seller_verified boolean not null default false,  -- (레거시, 더 이상 사용하지 않음)
  seller_rating numeric(2,1),
  seller_trade_count integer not null default 0,
  status text not null default 'available' check (status in ('available','reserved','sold')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 구해요
create table if not exists public.wants (
  id uuid primary key default gen_random_uuid(),
  course text not null,
  title text not null,
  max_price integer check (max_price is null or max_price >= 0),
  note text default '',
  is_example boolean not null default false,
  buyer_id text not null,
  buyer_nickname text not null,
  buyer_meta text default '',
  created_at timestamptz not null default now()
);

-- 거래 신청 (직접 이체 흐름: requested→accepted→paid→dropped→completed)
create table if not exists public.requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  listing_title text,
  buyer_id text not null,
  buyer_nickname text not null,
  buyer_meta text default '',
  seller_id text not null,
  seller_nickname text not null,
  seller_meta text default '',
  offer_price integer not null check (offer_price >= 0),
  status text not null default 'requested'
    check (status in ('requested','accepted','paid','dropped','completed','disputed','cancelled','refunded')),
  place text default '백산관 1층 로비',
  drop_time text,
  drop_note text,
  drop_photo text,                  -- 놔두기 사진 인증 (필수, 압축 data URL)
  review_rating integer check (review_rating is null or review_rating between 1 and 5),
  review_text text default '',
  accepted_at timestamptz,          -- 수락 시각 (이체 기한 12시간 기준)
  paid_at timestamptz,
  dropped_at timestamptz,           -- 놔두기 시각 (수령 기한 48시간 기준)
  completed_at timestamptz,
  created_at timestamptz not null default now(),  -- 신청 시각 (수락 기한 24시간 기준)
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

-- 찜
create table if not exists public.favorites (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, listing_id)
);

-- 후기 (거래 완료 후 1~5점 + 내용)
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.requests(id) on delete set null,
  listing_id uuid references public.listings(id) on delete set null,
  reviewer_id text not null,
  seller_id text not null,
  rating integer not null check (rating between 1 and 5),
  body text default '',
  created_at timestamptz not null default now()
);

-- 신고
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references public.listings(id) on delete set null,
  reporter_id text not null,
  seller_id text,
  reason text not null,
  detail text default '',
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at timestamptz not null default now()
);

-- 사이트 내 알림 기록 (email/sent_at은 예전 데이터 호환용)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  email text,
  title text not null,
  body text default '',
  request_id uuid references public.requests(id) on delete set null,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

-- 웹푸시 구독 (브라우저마다 1행, actor_id는 localStorage 사용자 id)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null,
  endpoint text not null unique,    -- 푸시 서비스 주소 (브라우저 구독마다 다름)
  p256dh text not null,             -- 구독 공개키 (메시지 암호화용)
  auth text not null,               -- 구독 인증 비밀 (메시지 암호화용)
  user_agent text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists push_subscriptions_actor_idx on public.push_subscriptions (actor_id);

-- 예전 스키마에서 업그레이드하는 경우를 위한 컬럼 추가
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists phone text default '';
alter table public.listings add column if not exists edition text;
alter table public.listings alter column edition drop not null;  -- 판수는 선택 입력
alter table public.listings add column if not exists photo_url text;
alter table public.listings add column if not exists cover_url text;
alter table public.listings add column if not exists publisher text default '';
alter table public.listings add column if not exists is_example boolean not null default false;
alter table public.listings add column if not exists seller_dept text default '';
alter table public.listings add column if not exists seller_grade text default '';
alter table public.listings add column if not exists seller_trade_count integer not null default 0;
alter table public.listings add column if not exists updated_at timestamptz not null default now();
alter table public.wants add column if not exists buyer_meta text default '';
alter table public.wants add column if not exists is_example boolean not null default false;
alter table public.requests add column if not exists buyer_meta text default '';
alter table public.requests add column if not exists seller_meta text default '';
alter table public.requests add column if not exists review_text text default '';
alter table public.requests add column if not exists accepted_at timestamptz;
alter table public.requests add column if not exists paid_at timestamptz;
alter table public.requests add column if not exists dropped_at timestamptz;
alter table public.requests add column if not exists completed_at timestamptz;

create index if not exists listings_created_idx on public.listings (created_at desc);
create index if not exists listings_course_idx on public.listings (course);
create index if not exists listings_seller_idx on public.listings (seller_id);
create index if not exists requests_buyer_idx on public.requests (buyer_id);
create index if not exists requests_seller_idx on public.requests (seller_id);
create index if not exists requests_status_idx on public.requests (status, created_at);
create index if not exists messages_request_idx on public.messages (request_id, created_at);
create index if not exists reviews_seller_idx on public.reviews (seller_id, created_at desc);
create index if not exists notifications_unsent_idx on public.notifications (sent_at, created_at);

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
drop trigger if exists listings_touch on public.listings;
create trigger listings_touch before update on public.listings
  for each row execute function public.touch_updated_at();
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ------------------------------------------------------------
-- RLS (Row Level Security)
-- 프로토타입: anon 키로 조회/등록/수정/삭제를 허용합니다.
-- 실서비스 전환 시 auth.uid() = seller_id/buyer_id 조건으로 교체하세요.
-- ------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.listings      enable row level security;
alter table public.wants         enable row level security;
alter table public.requests      enable row level security;
alter table public.messages      enable row level security;
alter table public.favorites     enable row level security;
alter table public.reviews       enable row level security;
alter table public.reports       enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

do $$
declare t text;
begin
  foreach t in array array['profiles','listings','wants','requests','messages','favorites','reviews','reports','notifications','push_subscriptions']
  loop
    execute format('drop policy if exists "%s all" on public.%I', t, t);
    execute format('create policy "%s all" on public.%I for all using (true) with check (true)', t, t);
  end loop;
end $$;

-- API 접근 권한 (publishable/anon 키로 읽고 쓰기)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
