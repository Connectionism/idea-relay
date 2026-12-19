// A separate database and cookie namespace for manual acceptance.
process.env.DB_PATH = 'data/trial.sqlite'
process.env.PORT = '4175'
process.env.RELAY_TRIAL = '1'
await import('./index.mjs')
