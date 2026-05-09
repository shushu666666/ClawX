export const HOST_API_BIND_HOST = '127.0.0.1';

let hostApiToken = '';

export function setHostApiToken(token: string): void {
  hostApiToken = token;
}

export function getHostApiToken(): string {
  return hostApiToken;
}
