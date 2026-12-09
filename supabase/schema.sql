-- =============================================================================
-- Quản lý phòng — Điều hành công việc, Chấm công, Tăng ca & Tài sản Vật tư
-- Copy toàn bộ đoạn SQL này dán vào Supabase SQL Editor và bấm Run.
-- =============================================================================

create extension if not exists "pgcrypto";

-- 1. Nhân viên (team_members) — gồm cả thông tin tài khoản đăng nhập (mật khẩu tự động băm an toàn bằng pgcrypto)
create table if not exists public.team_members (
  id text primary key,
  employee_code text not null unique,
  name text not null,
  role text not null default '',
  access_role text not null default 'user' check (access_role in ('admin', 'user')),
  unit text not null default '',
  email text not null default '',
  phone text not null default '',
  shift text not null default 'Hành chính',
  status text not null default 'Đang làm việc' check (status in ('Đang làm việc', 'Đang công tác', 'Nghỉ phép')),
  avatar text,
  username text unique,
  password_hash text,
  account_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.team_members add column if not exists username text;
alter table public.team_members add column if not exists password_hash text;
alter table public.team_members add column if not exists account_active boolean not null default true;

create unique index if not exists idx_team_members_username_lower
  on public.team_members (lower(username))
  where username is not null and btrim(username) <> '';

-- Tự động mã hóa mật khẩu bằng bcrypt khi nhập trực tiếp trên Supabase Table Editor
create or replace function public.hash_team_member_password()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if new.username is not null then
    new.username := nullif(lower(btrim(new.username)), '');
  end if;

  if new.password_hash is not null and btrim(new.password_hash) <> '' then
    if left(new.password_hash, 7) <> 'scrypt:'
       and left(new.password_hash, 4) not in ('$2a$', '$2b$', '$2y$') then
      new.password_hash := crypt(new.password_hash, gen_salt('bf'));
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_hash_team_member_password on public.team_members;
create trigger trg_hash_team_member_password
before insert or update of username, password_hash on public.team_members
for each row execute function public.hash_team_member_password();

-- Hàm kiểm tra mật khẩu đã băm bcrypt phía database
create or replace function public.verify_member_password(p_member_id text, p_password text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select password_hash into v_hash
  from public.team_members
  where id = p_member_id;

  if v_hash is null or v_hash = '' then
    return false;
  end if;

  return crypt(p_password, v_hash) = v_hash;
end;
$$;

-- 2. Quản lý công việc theo ngày / tháng / năm (daily_tasks)
create table if not exists public.daily_tasks (
  id text primary key,
  title text not null,
  description text not null default '',
  assignee_id text references public.team_members(id) on delete set null,
  created_by_id text references public.team_members(id) on delete set null,
  period_type text not null default 'day' check (period_type in ('day', 'month', 'year')),
  priority text not null default 'Trung bình' check (priority in ('Cao', 'Trung bình', 'Thấp')),
  status text not null default 'Chờ xử lý' check (status in ('Chờ xử lý', 'Đang thực hiện', 'Hoàn thành')),
  review_status text not null default 'Chưa đánh giá' check (review_status in ('Chưa đánh giá', 'Chờ phê duyệt', 'Đã duyệt đạt', 'Cần bổ sung')),
  review_rating integer check (review_rating between 1 and 5),
  review_note text not null default '',
  reviewed_by_id text references public.team_members(id) on delete set null,
  work_date date not null default current_date,
  due_date date not null default current_date,
  completed_at timestamptz,
  related_asset_code text,
  category text not null default 'Vận hành nhóm',
  subtasks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.daily_tasks add column if not exists subtasks jsonb not null default '[]'::jsonb;

-- 3. Đăng ký tăng ca (overtime_requests)
create table if not exists public.overtime_requests (
  id text primary key,
  member_id text not null references public.team_members(id) on delete cascade,
  work_date date not null,
  start_time text not null,
  end_time text not null,
  hours numeric(5,2) not null check (hours > 0),
  day_type text not null default 'Ngày đi làm' check (day_type in ('Ngày đi làm', 'Ngày nghỉ')),
  reason text not null default '',
  status text not null default 'Đã duyệt' check (status in ('Chờ duyệt', 'Đã duyệt', 'Từ chối')),
  approved_by_id text references public.team_members(id) on delete set null,
  admin_note text not null default '',
  created_at timestamptz not null default now()
);

-- 4. Đi muộn / Về sớm / Nghỉ phép (attendance_requests)
create table if not exists public.attendance_requests (
  id text primary key,
  member_id text not null references public.team_members(id) on delete cascade,
  request_type text not null check (request_type in ('Đi muộn', 'Về sớm', 'Nghỉ phép năm', 'Nghỉ việc riêng', 'Nghỉ ốm')),
  request_date date not null,
  time_or_duration text not null,
  duration_hours numeric(5,2),
  sessions integer default 1,
  unexcused boolean not null default false,
  reason text not null default '',
  status text not null default 'Chờ duyệt' check (status in ('Chờ duyệt', 'Đã duyệt', 'Từ chối')),
  approved_by_id text references public.team_members(id) on delete set null,
  admin_note text not null default '',
  created_at timestamptz not null default now()
);

-- 5. Quản lý tài sản — Quần áo, Giày dép, Túi, Văn phòng phẩm (assets)
create table if not exists public.assets (
  id text primary key,
  code text not null unique,
  name text not null,
  category text not null,
  serial_number text not null default '',
  department text not null default '',
  custodian_id text references public.team_members(id) on delete set null,
  location text not null default '',
  purchase_date date,
  warranty_until date,
  purchase_value bigint not null default 0 check (purchase_value >= 0),
  quantity integer not null default 1 check (quantity >= 0),
  damaged_quantity integer not null default 0 check (damaged_quantity >= 0),
  status text not null default 'Đang sử dụng' check (status in ('Đang sử dụng', 'Hư hỏng')),
  notes text not null default '',
  updated_at date not null default current_date
);

-- 6. Kho đồ & Văn phòng phẩm (supplies)
create table if not exists public.supplies (
  id text primary key,
  code text not null unique,
  name text not null,
  category text not null,
  unit text not null default 'Cái',
  quantity integer not null default 0 check (quantity >= 0),
  min_quantity integer not null default 0 check (min_quantity >= 0),
  unit_price bigint not null default 0 check (unit_price >= 0),
  condition text not null default 'Hoạt động tốt' check (condition in ('Hoạt động tốt', 'Hư hỏng')),
  location text not null default '',
  supplier text not null default '',
  notes text not null default '',
  updated_at date not null default current_date
);

-- 7. Sổ Nhập kho / Xuất sử dụng & Bàn giao (stock_movements)
create table if not exists public.stock_movements (
  id text primary key,
  voucher_code text not null unique,
  supply_id text,
  supply_code text not null,
  supply_name text not null,
  unit text not null,
  movement_type text not null check (movement_type in ('Nhập kho', 'Xuất sử dụng', 'Điều chỉnh kiểm kê')),
  quantity integer not null check (quantity >= 0),
  stock_after integer not null check (stock_after >= 0),
  department text not null default '',
  handled_by_id text references public.team_members(id) on delete set null,
  reason text not null default '',
  movement_date date not null default current_date,
  created_at timestamptz not null default now()
);

-- 8. Lịch Bảo trì & Kiểm kê (maintenance_records)
create table if not exists public.maintenance_records (
  id text primary key,
  code text not null unique,
  asset_id text references public.assets(id) on delete set null,
  asset_code text not null,
  asset_name text not null,
  maintenance_type text not null check (maintenance_type in ('Bảo dưỡng định kỳ', 'Sửa chữa', 'Hiệu chuẩn', 'Kiểm kê tài sản')),
  scheduled_date date not null,
  assignee_id text references public.team_members(id) on delete set null,
  estimated_cost bigint not null default 0 check (estimated_cost >= 0),
  status text not null default 'Lên kế hoạch' check (status in ('Lên kế hoạch', 'Đang thực hiện', 'Hoàn thành')),
  notes text not null default '',
  created_at timestamptz not null default now()
);

-- Indexes tối ưu truy vấn
create index if not exists idx_daily_tasks_work_date on public.daily_tasks (work_date desc);
create index if not exists idx_overtime_status_date on public.overtime_requests (status, work_date desc);
create index if not exists idx_attendance_status_date on public.attendance_requests (status, request_date desc);
create index if not exists idx_supplies_category_condition on public.supplies (category, condition);
create index if not exists idx_assets_category_status on public.assets (category, status);
create index if not exists idx_stock_movements_date on public.stock_movements (movement_date desc);

-- Bật Row Level Security (RLS)
alter table public.team_members enable row level security;
alter table public.daily_tasks enable row level security;
alter table public.overtime_requests enable row level security;
alter table public.attendance_requests enable row level security;
alter table public.assets enable row level security;
alter table public.supplies enable row level security;
alter table public.stock_movements enable row level security;
alter table public.maintenance_records enable row level security;

-- Chính sách truy cập nội bộ
drop policy if exists "Allow authenticated read/write team_members" on public.team_members;
drop policy if exists "Allow authenticated read/write daily_tasks" on public.daily_tasks;
drop policy if exists "Allow authenticated read/write overtime_requests" on public.overtime_requests;
drop policy if exists "Allow authenticated read/write attendance_requests" on public.attendance_requests;
drop policy if exists "Allow authenticated read/write assets" on public.assets;
drop policy if exists "Allow authenticated read/write supplies" on public.supplies;
drop policy if exists "Allow authenticated read/write stock_movements" on public.stock_movements;
drop policy if exists "Allow authenticated read/write maintenance_records" on public.maintenance_records;

create policy "Allow authenticated read/write team_members" on public.team_members for all using (true) with check (true);
create policy "Allow authenticated read/write daily_tasks" on public.daily_tasks for all using (true) with check (true);
create policy "Allow authenticated read/write overtime_requests" on public.overtime_requests for all using (true) with check (true);
create policy "Allow authenticated read/write attendance_requests" on public.attendance_requests for all using (true) with check (true);
create policy "Allow authenticated read/write assets" on public.assets for all using (true) with check (true);
create policy "Allow authenticated read/write supplies" on public.supplies for all using (true) with check (true);
create policy "Allow authenticated read/write stock_movements" on public.stock_movements for all using (true) with check (true);
create policy "Allow authenticated read/write maintenance_records" on public.maintenance_records for all using (true) with check (true);

-- 9. Kho lưu trữ tài khoản đăng nhập phía máy chủ (chỉ server dùng SUPABASE_SERVICE_ROLE_KEY truy cập, chặn hoàn toàn trình duyệt)
create table if not exists public.app_auth_store (
  id text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.app_auth_store enable row level security;

