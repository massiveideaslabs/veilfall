import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { join } from 'node:path';
/** The small D1 surface used by the service, backed by actual SQLite transactions for tests. */
export function testDatabase(filename=':memory:', {migrate=true}={}) {
  const sql=new DatabaseSync(filename);sql.exec('PRAGMA foreign_keys = ON');
  const migrations=join(import.meta.dirname,'../drizzle');
  if(migrate)for(const f of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(join(migrations,f),'utf8'));
  class Statement {
    constructor(text,params=[]){this.text=text;this.params=params;}
    bind(...params){return new Statement(this.text,params);}
    async first(column){const row=sql.prepare(this.text).get(...this.params)??null;return column?row?.[column]??null:row;}
    async all(){return {success:true,results:sql.prepare(this.text).all(...this.params)};}
    async run(){const result=sql.prepare(this.text).run(...this.params);return {success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};}
  }
  return {sql,prepare:text=>new Statement(text),async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const results=[];for(const stmt of statements){const prepared=sql.prepare(stmt.text);if(prepared.columns().length)results.push({success:true,results:prepared.all(...stmt.params)});else{const result=prepared.run(...stmt.params);results.push({success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}});}}sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}},close:()=>sql.close()};
}
