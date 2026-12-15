// Runs inside the local Evolution container, with its instance key kept there.
// Input is a terminal AWX event, never a destination, sender or free-form text.
const [id, job, status, recipientSuffix] = process.argv.slice(2);
if (!/^\d{4}$/.test(recipientSuffix) || !/^\d{4}$/.test(process.argv[6]))
  throw Error('Account confirmation required');
const allowed = [
  'restore_pool',
  'restore_index',
  'rollback',
  'resize',
  'restore_cache',
  'scale_workers',
];
if (
  !/^\d+$/.test(id) ||
  !allowed.includes(job) ||
  !['successful', 'failed', 'error', 'canceled'].includes(status)
)
  throw Error('Invalid job');
async function call(route, body) {
  const response = await fetch('http://127.0.0.1:8080/' + route, {
    method: body ? 'POST' : 'GET',
    headers: {
      apikey: process.env.AUTHENTICATION_API_KEY,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error('Evolution HTTP ' + response.status);
  return response.json();
}
const instances = await call('instance/fetchInstances');
function phone(name, suffix) {
  const number = instances
    .find((x) => x.name === name)
    ?.ownerJid?.split('@')[0];
  if (!/^55\d{10,11}$/.test(number) || !number.endsWith(suffix))
    throw Error('Unexpected account');
  return number;
}
const sender = phone('corporate', process.argv[6]);
const destination = phone('personal', recipientSuffix);
if (
  sender === destination ||
  (await call('instance/connectionState/corporate')).instance?.state !== 'open'
)
  throw Error('Professional sender offline');
const response = await call('message/sendText/corporate', {
  number: destination,
  text:
    'Command Center • Laboratório\nAWX #' +
    id +
    ' · ' +
    job +
    '\nResultado: ' +
    status,
});
if (!response.key?.id) throw Error('Unknown acknowledgement');
console.log('accepted');
