import { chooseWallet, connectedWallet } from '../wallet/discovery.js'

const panel = document.querySelector('#test-payment')
const status = panel.querySelector('[role="status"]')
const createButton = panel.querySelector('#test-payment-create')
const payButton = panel.querySelector('#test-payment-confirm')
const submitButton = panel.querySelector('#test-payment-submit')
const getButton = panel.querySelector('#test-payment-check')
const quote = panel.querySelector('#test-payment-quote')
const hashInput = panel.querySelector('#test-payment-hash')
const prefix = '/en/account/test-payment-orders'
const storageKey = 'folio:test-payment:' + panel.dataset.reader
let order
let saved
try {
  saved = JSON.parse(localStorage.getItem(storageKey)) ?? {}
} catch {
  saved = {}
}

function remember(values) {
  Object.assign(saved, values)
  try {
    localStorage.setItem(storageKey, JSON.stringify(saved))
  } catch {
    // The current page can still finish the flow without browser storage.
  }
}

async function request(path, body) {
  const response = await fetch(prefix + path, body ? {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Reader-ID': panel.dataset.reader },
    body: JSON.stringify(body),
  } : {})
  if (!response.ok) {
    const messages = {
      404: 'The order or wallet is unavailable. Sign in with the wallet you want to use.',
      409: 'This request conflicts with an existing quote. Resume your order or wait for its quote to expire.',
    }
    throw new Error(messages[response.status] || 'The test payment service is temporarily unavailable.')
  }
  if (response.status !== 202) return response.json()
}

function display(data) {
  order = data
  const units = data.token_units.padStart(7, '0')
  const amount = units.slice(0, -6) + '.' + units.slice(-6)
  const expires = new Date(data.expires_at)
  quote.hidden = false
  for (const [field, value] of Object.entries({
    amount: amount + ' test USDC', payer: data.payer, treasury: data.treasury, expires: expires.toLocaleString(),
  })) quote.querySelector('[data-quote="' + field + '"]').textContent = value
  const attempts = data.attempts || []
  payButton.hidden = attempts.length > 0 || !!saved.hash || expires.getTime() <= Date.now()
  panel.querySelector('#test-payment-recovery').hidden = false
  submitButton.hidden = getButton.hidden = hashInput.hidden = false
  panel.querySelector('label[for="test-payment-hash"]').hidden = false
  if (attempts.some(attempt => attempt.status === 'verified')) {
    status.textContent = 'Testnet transfer verified. Reload your account to see any test membership and credit grant.'
  } else if (attempts.length) {
    const labels = {
      pending: 'Waiting for the transaction receipt.',
      confirming: 'The transfer is waiting for finality.',
      failed: 'The transaction failed on-chain.',
      mismatch: 'The transfer does not match the quote.',
      underpaid: 'The transfer amount is below the quote.',
      overpaid: 'The transfer amount is above the quote.',
      outside_window: 'The transfer was made outside the quote window.',
      reorganized: 'The block changed. The service will check again.',
      review: 'This transfer needs reconciliation.',
    }
    status.textContent = attempts.map(attempt => labels[attempt.status] || 'Receipt check pending.').join(' ')
  }
}

async function run(button, fn) {
  button.disabled = true
  try {
    await fn()
  } catch (error) {
    status.textContent = error?.code === 4001
      ? 'The wallet request was cancelled.'
      : error instanceof Error ? error.message : 'The wallet request failed.'
  } finally {
    button.disabled = false
  }
}

async function history() {
  const orders = await request('')
  const area = panel.querySelector('#test-payment-history')
  const list = area.querySelector('ul')
  list.replaceChildren()
  for (const item of orders) {
    const element = document.createElement('li')
    const button = document.createElement('button')
    button.className = 'ui-btn'
    button.type = 'button'
    button.textContent = 'Plus test order · ' + new Date(item.created_at).toLocaleString()
    button.addEventListener('click', () => run(button, async () => {
      const resumed = await request('/' + item.id)
      const submitted = resumed.attempts?.at(-1)?.tx_hash || ''
      const preserved = item.id === saved.orderID ? saved.hash : ''
      remember({ orderID: item.id, hash: submitted || preserved })
      hashInput.value = saved.hash
      status.textContent = ''
      display(resumed)
    }))
    element.append(button)
    list.append(element)
  }
  area.hidden = orders.length === 0
}

createButton.addEventListener('click', () => run(createButton, async () => {
  if (order && new Date(order.expires_at).getTime() > Date.now()) {
    display(await request('/' + order.id))
    return
  }
  const provider = await chooseWallet()
  if (!provider) return
  const { address } = await connectedWallet(provider, 84532)
  const requestID = !saved.orderID && saved.requestID ? saved.requestID : crypto.randomUUID()
  remember({ requestID, orderID: '', hash: '' })
  const next = await request('', { payer: address.toLowerCase(), request_id: requestID })
  remember({ orderID: next.id })
  hashInput.value = ''
  status.textContent = 'Review the quote before confirming in your wallet. Your wallet may charge testnet gas.'
  display(next)
  await history()
}))

payButton.addEventListener('click', () => run(payButton, async () => {
  if (saved.hash || !order || Date.now() >= new Date(order.expires_at).getTime()) {
    throw new Error('This quote is no longer available for another transfer.')
  }
  const provider = await chooseWallet()
  if (!provider) return
  const { address } = await connectedWallet(provider, 84532)
  const from = address.toLowerCase()
  if (from !== order.payer || order.chain_id !== 84532 || order.token !== '0x036cbd53842c5426634e7929541ec2318f3dcf7e') {
    throw new Error('Reconnect the wallet and network shown in the quote.')
  }
  const amount = BigInt(order.token_units).toString(16).padStart(64, '0')
  const data = '0xa9059cbb' + order.treasury.slice(2).padStart(64, '0') + amount
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [{ from, to: order.token, data }],
  })
  hashInput.value = hash
  remember({ hash })
  payButton.hidden = true
  await submit()
}))

async function submit() {
  const hash = hashInput.value.trim()
  if (!/^0x[0-9a-f]{64}$/i.test(hash)) throw new Error('Enter a valid transaction hash.')
  remember({ hash })
  await request('/' + order.id + '/transactions', { tx_hash: hash })
  display(await request('/' + order.id))
}

submitButton.addEventListener('click', () => run(submitButton, submit))
getButton.addEventListener('click', () => run(getButton, async () => display(await request('/' + order.id))))
if (saved.orderID) {
  hashInput.value = saved.hash || ''
  void run(getButton, async () => display(await request('/' + saved.orderID)))
}

void history().catch(() => {
  if (!status.textContent) status.textContent = 'Recent test orders are temporarily unavailable.'
})
