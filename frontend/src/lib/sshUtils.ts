export function encodeOpenSshPrivateKey(
  seed: Uint8Array,
  pubkey: Uint8Array,
  comment: string = "servirtua"
): string {
  const parts: Uint8Array[] = []

  const writeBytes = (b: Uint8Array) => {
    const len = new Uint8Array(4)
    new DataView(len.buffer).setUint32(0, b.length)
    parts.push(len, b)
  }

  const writeString = (s: string) => {
    const b = new TextEncoder().encode(s)
    writeBytes(b)
  }

  const writeUint32 = (n: number) => {
    const b = new Uint8Array(4)
    new DataView(b.buffer).setUint32(0, n)
    parts.push(b)
  }

  const algoBytes = new TextEncoder().encode("ssh-ed25519")
  const algoLen = new Uint8Array(4)
  new DataView(algoLen.buffer).setUint32(0, algoBytes.length)

  const pubKeyLen = new Uint8Array(4)
  new DataView(pubKeyLen.buffer).setUint32(0, pubkey.length)

  const pubBlobParts = [algoLen, algoBytes, pubKeyLen, pubkey]
  const pubBlobTotal = pubBlobParts.reduce((acc, p) => acc + p.length, 0)
  const pubkeyBlob = new Uint8Array(pubBlobTotal)
  let offset = 0
  for (const p of pubBlobParts) {
    pubkeyBlob.set(p, offset)
    offset += p.length
  }

  const checkint = window.crypto.getRandomValues(new Uint32Array(1))[0]
  const privParts: Uint8Array[] = []
  const cBuf = new Uint8Array(4)
  new DataView(cBuf.buffer).setUint32(0, checkint)
  privParts.push(cBuf, cBuf)

  privParts.push(algoLen, algoBytes)
  privParts.push(pubKeyLen, pubkey)

  const priv64 = new Uint8Array(64)
  priv64.set(seed, 0)
  priv64.set(pubkey, 32)
  const priv64Len = new Uint8Array(4)
  new DataView(priv64Len.buffer).setUint32(0, 64)
  privParts.push(priv64Len, priv64)

  const commentBytes = new TextEncoder().encode(comment)
  const commentLen = new Uint8Array(4)
  new DataView(commentLen.buffer).setUint32(0, commentBytes.length)
  privParts.push(commentLen, commentBytes)

  const privBodyTotal = privParts.reduce((acc, p) => acc + p.length, 0)
  const padLen = 8 - (privBodyTotal % 8)
  const padBytes = new Uint8Array(padLen)
  for (let i = 0; i < padLen; i++) padBytes[i] = i + 1
  privParts.push(padBytes)

  const privBlobTotal = privParts.reduce((acc, p) => acc + p.length, 0)
  const privkeyBlob = new Uint8Array(privBlobTotal)
  offset = 0
  for (const p of privParts) {
    privkeyBlob.set(p, offset)
    offset += p.length
  }

  const magic = new Uint8Array([
    111, 112, 101, 110, 115, 115, 104, 45, 107, 101, 121, 45, 118, 49, 0
  ])

  parts.push(magic)
  writeString("none")
  writeString("none")
  writeString("")
  writeUint32(1)
  writeBytes(pubkeyBlob)
  writeBytes(privkeyBlob)

  const fullTotal = parts.reduce((acc, p) => acc + p.length, 0)
  const fullBytes = new Uint8Array(fullTotal)
  offset = 0
  for (const p of parts) {
    fullBytes.set(p, offset)
    offset += p.length
  }

  let binary = ""
  for (let i = 0; i < fullBytes.length; i++) {
    binary += String.fromCharCode(fullBytes[i])
  }
  const b64 = btoa(binary)
  const lines = b64.match(/.{1,70}/g)?.join("\n") || b64
  return `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines}\n-----END OPENSSH PRIVATE KEY-----\n`
}

export async function generateOpenSshKeyPair(comment: string = "servirtua-generated"): Promise<{
  publicKey: string
  privateKeyPem: string
}> {
  const keyPair = await window.crypto.subtle.generateKey(
    { name: "Ed25519" },
    true,
    ["sign", "verify"]
  )

  const pubRaw = await window.crypto.subtle.exportKey("raw", keyPair.publicKey)
  const pubBytes = new Uint8Array(pubRaw)

  const algoNameBytes = new TextEncoder().encode("ssh-ed25519")
  const buf = new ArrayBuffer(4 + algoNameBytes.length + 4 + pubBytes.length)
  const view = new DataView(buf)
  view.setUint32(0, algoNameBytes.length)
  new Uint8Array(buf, 4, algoNameBytes.length).set(algoNameBytes)
  view.setUint32(4 + algoNameBytes.length, pubBytes.length)
  new Uint8Array(buf, 8 + algoNameBytes.length, pubBytes.length).set(pubBytes)
  const pubB64 = btoa(String.fromCharCode(...new Uint8Array(buf)))
  const publicKey = `ssh-ed25519 ${pubB64} ${comment}`

  const privDer = await window.crypto.subtle.exportKey("pkcs8", keyPair.privateKey)
  const privBytes = new Uint8Array(privDer)
  const seedBytes = privBytes.slice(-32)

  const privateKeyPem = encodeOpenSshPrivateKey(seedBytes, pubBytes, comment)

  return { publicKey, privateKeyPem }
}