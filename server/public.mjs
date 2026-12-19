import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const status = JSON.parse(execFileSync('tailscale',['status','--json'],{encoding:'utf8'}))
if (status.BackendState !== 'Running') throw Error('请先连接 Tailscale')
const name = status.Self.DNSName.replace(/\.$/,'').toLowerCase()
if (!name) throw Error('缺少域名')
process.env.RELAY_PUBLIC_HOST = name
process.env.DB_PATH = 'data/public.sqlite'
process.env.PORT = '4189'
const release = new URL('../public-dist/7913e00/server/index.mjs', import.meta.url)
await import(existsSync(release) ? release.href : './index.mjs')
