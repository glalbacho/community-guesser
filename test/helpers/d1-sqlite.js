import {DatabaseSync} from "node:sqlite";

// D1-shaped adapter backed by real SQL, with asynchronous statement boundaries
// so concurrent callers can exercise optimistic-lock conflicts.
export function database(){
  const sql=new DatabaseSync(":memory:");
  const statements=new WeakMap();
  return {
    prepare(query){
      let values=[];
      function execute(){
        const result=sql.prepare(query).run(...values);
        return {meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}};
      }
      const statement={
        bind(...args){values=args.map(value=>value instanceof ArrayBuffer?new Uint8Array(value):value);return this;},
        async run(){await Promise.resolve();return execute();},
        async first(){await Promise.resolve();return sql.prepare(query).get(...values)||null;},
        async all(){await Promise.resolve();return {results:sql.prepare(query).all(...values)};}
      };
      statements.set(statement,execute);
      return statement;
    },
    async batch(batch){
      await Promise.resolve();
      sql.exec("BEGIN");
      try{
        const result=batch.map(statement=>statements.get(statement)());
        sql.exec("COMMIT");
        return result;
      }catch(error){
        sql.exec("ROLLBACK");
        throw error;
      }
    }
  };
}
