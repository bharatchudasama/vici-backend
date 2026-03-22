export interface AuthUser {
  id: string;
  email: string;
  name: string;
  skill_level: number;
  agent_email_handle?: string;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface RegisterResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}
