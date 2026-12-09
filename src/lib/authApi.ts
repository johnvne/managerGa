import type {
  MemberAccessRole,
  MemberShift,
  MemberStatus,
  TeamMember,
} from '../types/workspace';

export interface AuthStatusResponse {
  needsAdminSetup: boolean;
  envAdminConfigured: boolean;
  defaultAdminUsername: string;
  defaultAdminName: string;
}

export interface AuthSessionResponse {
  token: string;
  user: TeamMember;
  members: TeamMember[];
}

export interface AuthBootstrapResponse {
  authenticated: boolean;
  token?: string;
  user?: TeamMember;
  members?: TeamMember[];
  status: AuthStatusResponse;
}

export interface CreateMemberPayload {
  employeeCode: string;
  name: string;
  role: string;
  accessRole: MemberAccessRole;
  unit: string;
  email: string;
  phone: string;
  shift: MemberShift;
  status: MemberStatus;
  username?: string;
  password?: string;
}

export interface UpdateMemberPayload {
  employeeCode: string;
  name: string;
  role: string;
  accessRole: MemberAccessRole;
  unit: string;
  email: string;
  phone: string;
  shift: MemberShift;
  status: MemberStatus;
}

export interface UpdateAccountPayload {
  username?: string;
  password?: string;
  accountActive?: boolean;
}

async function apiJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      credentials: 'same-origin',
      headers: {
        ...headers,
        ...(options.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new Error('Không thể kết nối máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.');
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('Máy chủ API chưa sẵn sàng hoặc không phản hồi đúng định dạng. Vui lòng thử lại.');
  }

  const body = (await res.json().catch(() => null)) as ({ error?: string } & T) | null;
  if (!body) {
    throw new Error('Dữ liệu phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.');
  }
  if (!res.ok) {
    throw new Error(body.error || 'Không thể kết nối máy chủ. Vui lòng thử lại.');
  }
  return body;
}

export const authApi = {
  getSession(): Promise<AuthBootstrapResponse> {
    return apiJson<AuthBootstrapResponse>('/api/auth/session');
  },
  getStatus(): Promise<AuthStatusResponse> {
    return apiJson<AuthStatusResponse>('/api/auth/status');
  },
  login(username: string, password: string): Promise<AuthSessionResponse> {
    return apiJson<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  logout(token: string): Promise<{ ok: boolean }> {
    return apiJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
  },
  changePassword(
    token: string,
    currentPassword: string,
    newPassword: string
  ): Promise<{ ok: boolean }> {
    return apiJson<{ ok: boolean }>(
      '/api/auth/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      token
    );
  },
  createMember(
    token: string,
    payload: CreateMemberPayload
  ): Promise<{ member: TeamMember; members: TeamMember[] }> {
    return apiJson<{ member: TeamMember; members: TeamMember[] }>(
      '/api/members',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
  },
  updateMember(
    token: string,
    id: string,
    payload: UpdateMemberPayload
  ): Promise<{ member: TeamMember; members: TeamMember[] }> {
    return apiJson<{ member: TeamMember; members: TeamMember[] }>(
      `/api/members/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      token
    );
  },
  updateAccount(
    token: string,
    id: string,
    payload: UpdateAccountPayload
  ): Promise<{ member: TeamMember; members: TeamMember[] }> {
    return apiJson<{ member: TeamMember; members: TeamMember[] }>(
      `/api/members/${encodeURIComponent(id)}/account`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    );
  },
  deleteMember(
    token: string,
    id: string
  ): Promise<{ deletedId: string; members: TeamMember[] }> {
    return apiJson<{ deletedId: string; members: TeamMember[] }>(
      `/api/members/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    );
  },
};
