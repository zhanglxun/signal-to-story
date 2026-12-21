import {readFileSync} from "node:fs"
import {resolve} from "node:path"
import {expect,it} from "vitest"
import {REPO_ROOT} from "../../../testing/db/pglite-harness"
it("keeps the two isolated builds and the publish whitelist aligned",()=>{
const read=(path:string)=>readFileSync(resolve(REPO_ROOT,path),"utf8")
const config=JSON.parse(read("sense-console/src/config/site-channels.json"))
expect(JSON.parse(read("sense-site/src/config/site-channels.json"))).toEqual(config)
expect(Object.keys(config)).toHaveLength(16)
const sql=read("supabase/migrations/20261221091119_site_channel_metadata.sql")
expect(sql).toContain(Object.keys(config).map(key=>"'"+key+"'").join(","))
})
