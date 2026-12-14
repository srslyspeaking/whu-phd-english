// The public library needs only read-only requests. Each browser keeps its own study record.
const progressName = 'whu-phd-english:study-v3'

export async function loadBank() {
  const response = await fetch('./bank.json', {credentials:'omit'})
  if (!response.ok) throw Error('加载失败')
  return response.json()
}
export async function readAsset(path) {
  if (!/^assets\/f\d{2}\/(p\d{3}\.webp|original\.(pdf|doc|ppt|pps|htm\.download|rar))$/.test(path)) {
    throw Error('文件路径有误')
  }
  const response=await fetch('./'+path,{credentials:'omit'})
  if(!response.ok) throw Error('未能加载指定的资料')
  return response.blob()
}
export function restore() {
  return JSON.parse(localStorage.getItem(progressName)||'{}')
}
export async function persist(state) {
  localStorage.setItem(progressName,JSON.stringify(state))
}
