/**
 * A failed API call. `status` is the HTTP status, or 0 when there was none
 * ('network', 'invalid feed', 'no session', 'no worker'). The message never
 * contains a URL, so the signature stays out of logs and crash reports.
 */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}
