// The key is imported into memory for this page only. Files are authenticated
// separately, so a mobile reader can fetch a single page instead of the archive.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const progressName = 'whu-phd-english:v2'
let key, index, latest = 0
let pending = Promise.resolve()

function from64(text) {
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
}

function to64(bytes) {
  let s = ''
  for (let at = 0; at < bytes.length; at += 8192) {
    s += String.fromCharCode(...bytes.subarray(at, at + 8192))
  }
  return btoa(s)
}

async function decrypt(name, data, cryptoKey) {
  return crypto.subtle.decrypt({
    name: 'AES-GCM', iv: data.subarray(0, 12), additionalData: encoder.encode(name)
  }, cryptoKey, data.subarray(12))
}

async function fetchObject(name, cryptoKey) {
  if (!/^(?:catalog|[a-f0-9]{24})\.bin$/.test(name)) throw new Error('资源编号有误')
  const response = await fetch('./vault/' + name, { credentials: 'omit', referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('资源未能加载，请检查网络后重试')
  return decrypt(name, new Uint8Array(await response.arrayBuffer()), cryptoKey)
}

export async function unlock(text) {
  if (!crypto.subtle) throw new Error('请通过 HTTPS 访问题库')
  const secret = text.trim()
  if (!/^[\w-]{43}$/.test(secret)) throw new Error('请输入私人入口中的完整访问码')
  const raw = from64(secret)
  if (to64(raw).slice(0,43).replace(/\+/g,'-').replace(/\//g,'_') !== secret) throw new Error('访问码有误')
  const candidate = await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt','encrypt'])
  raw.fill(0)
  const data = await fetchObject('catalog.bin', candidate)
  const obj = JSON.parse(decoder.decode(data))
  index = obj.index
  key = candidate
  return obj.bank
}

export async function readAsset(path) {
  const names = index?.[path]
  if (!Array.isArray(names)) throw new Error('请先解锁题库')
  const parts = []
  for (let i=0; i<names.length; i+=3) {
    parts.push(...await Promise.all(names.slice(i,i+3).map(name=>fetchObject(name,key))))
  }
  const type = path.endsWith('.webp') ? 'image/webp' :
    path.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'
  return new Blob(parts,{type})
}

export async function restore() {
  const saved = localStorage.getItem(progressName)
  if (!saved) return {}
  return JSON.parse(decoder.decode(await decrypt(progressName,from64(saved),key)))
}

export function persist(state) {
  const id = ++latest
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const value = encoder.encode(JSON.stringify(state))
  pending = crypto.subtle.encrypt({
    name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(progressName)
  }, key, value).then(encrypted=>{
    if (id !== latest) return
    const bytes = new Uint8Array(12 + encrypted.byteLength)
    bytes.set(nonce)
    bytes.set(new Uint8Array(encrypted),12)
    localStorage.setItem(progressName,to64(bytes))
  })
  return pending
}

export async function lock() {
  await pending.catch(()=>{})
  key = index = undefined
  location.replace(location.pathname)
  location.reload()
}
