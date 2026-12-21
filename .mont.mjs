import sharp from 'sharp';
const [, , out, ...files] = process.argv;
const metas = await Promise.all(files.map((f) => sharp(f).metadata()));
const H = Math.max(...metas.map((m) => m.height));
const W = 390;
await sharp({
  create: {
    width: W * files.length + 10 * (files.length - 1),
    height: H,
    channels: 3,
    background: '#ff00ff',
  },
})
  .composite(files.map((f, i) => ({ input: f, left: i * (W + 10), top: 0 })))
  .png()
  .toFile(out);
