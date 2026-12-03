import { build } from 'esbuild';
await build({entryPoints:['main.tsx'],bundle:true,minify:true,format:'esm',jsx:'automatic',outdir:'../static',entryNames:'app',target:['safari16','chrome110'],define:{'process.env.NODE_ENV':'"production"'}});
