export const API_BASE = (import.meta as any).env?.VITE_API_BASE_URL || '';

export interface UserProfile {
  id: string;
  username: string;
  name: string;
  createdAt?: string;
}

export interface PythonQrResponse {
  user: UserProfile;
  qrImageDataUrl: string;
  qrRawData: string;
  remainingSeconds: number;
  remainingMs?: number;
  totpInterval: number;
}

export interface VerificationStageResult {
  stage: 'PARSE' | 'ED25519_SIG' | 'TOTP_WINDOW';
  title: string;
  passed: boolean;
  detail: string;
}

export interface VerificationSubject {
  uid: string;
  username: string;
  name: string;
}

export interface VerificationOutcome {
  logId?: string;
  verified: boolean;
  reasonCode: string;
  message: string;
  verifiedAt: string;
  subject?: VerificationSubject;
  stages: VerificationStageResult[];
}
