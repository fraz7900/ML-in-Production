const pg=require('pg')
const connect=pg.Pool.prototype.connect
pg.Pool.prototype.connect=function(...args){console.error("DB_CONNECT");return connect.apply(this,args)}
