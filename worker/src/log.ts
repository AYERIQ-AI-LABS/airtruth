// The worker's one log writer (O1). Every line is single-line JSON with an
// `event` field; Workers Logs stamps the time. Install ids arrive already
// hashed (idTag), never raw. ESLint bans console everywhere else in src.
export function log(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ event, ...fields }));
}
