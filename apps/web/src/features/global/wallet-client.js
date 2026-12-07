const connect = document.querySelector('#wallet-sign-in')
const reader = connect?.dataset.reader
const feedback = document.querySelector('#wallet-sign-in-status')

async function walletRequest(action, body) {
  const response = await fetch('/en/account/wallet/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(reader ? { 'X-Reader-ID': reader } : {}) },
    body: JSON.stringify(body),
    redirect: 'error',
  })
  if (response.status === 429) throw new Error('Please wait before requesting another signature.')
  if (response.status === 409) throw new Error(action === 'unlink'
    ? 'Keep at least one verified sign-in method.'
    : 'This wallet is already linked to another account.')
  if (!response.ok) throw new Error('Could not complete wallet sign-in. Try again.')
  if (response.status !== 204) return response.json()
}

connect?.addEventListener('click', async () => {
  const provider = window.ethereum
  if (!provider?.request) {
    feedback.textContent = 'Open this page in an EVM wallet browser or use email sign-in.'
    return
  }
  connect.disabled = true
  try {
    feedback.textContent = 'Connect your wallet to continue.'
    const [address] = await provider.request({ method: 'eth_requestAccounts' })
    if (!address) throw new Error('Select a wallet account to continue.')
    const hexChain = await provider.request({ method: 'eth_chainId' })
    const chainId = Number(hexChain)
    if (chainId !== Number(connect.dataset.chain)) {
      throw new Error('Switch your wallet to Base Sepolia and try again.')
    }
    const { message } = await walletRequest(reader ? 'link/challenge' : 'challenge', { address, chainId })
    feedback.textContent = 'Sign the message in your wallet. Signing does not cost gas.'
    const bytes = new TextEncoder().encode(message)
    const hex = '0x' + Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('')
    const signature = await provider.request({ method: 'personal_sign', params: [hex, address] })
    await walletRequest(reader ? 'link/verify' : 'verify', { signature })
    window.location.replace('/en/account')
  } catch (error) {
    feedback.textContent = error?.code === 4001
      ? 'Wallet sign-in was cancelled.'
      : error?.message?.startsWith('Switch your wallet') ||
        error?.message?.startsWith('Could not') ||
        error?.message?.startsWith('Please wait') ||
        error?.message?.startsWith('Select a wallet') || error?.message?.startsWith('This wallet')
        ? error.message
        : 'Wallet sign-in is unavailable. Try again or sign in with email.'
  } finally {
    connect.disabled = false
  }
})

for (const button of document.querySelectorAll('[data-unlink-wallet]')) {
  button.addEventListener('click', async () => {
    button.disabled = true
    try {
      await walletRequest('unlink', { address: button.dataset.unlinkWallet })
      window.location.reload()
    } catch (error) {
      feedback.textContent = error.message
      button.disabled = false
    }
  })
}
