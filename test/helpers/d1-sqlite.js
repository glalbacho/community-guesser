import {DatabaseSync} from "node:sqlite";

// D1-shaped adapter backed by real SQL, with asynchronous statement boundaries
// so concurrent callers can exercise optimistic-lock conflicts.
export function database(){
  const sql=new DatabaseSync(":memory:");
  return {prepare(query){
    let values=[];
    return {bind(...args){values=args;return this;},
      async run(){await Promise.resolve();const result=sql.prepare(query).run(...values);return {meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};},
      async first(){await Promise.resolve();return sql.prepare(query).get(...values)||null;},
      async all(){await Promise.resolve();return {results:sql.prepare(query).all(...values)};}
    };
  }};
}
