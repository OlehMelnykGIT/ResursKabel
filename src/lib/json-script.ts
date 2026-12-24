/**
 * JSON для вставки в <script> (JSON-LD, дані карти). JSON.stringify не екранує «<», тож назва з таблиці
 * на кшталт `</script><script>…` закрила б тег і виконалась. \u003c для JSON.parse і Google — той самий «<».
 */
export const jsonForScript = (data: unknown): string =>
  JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
