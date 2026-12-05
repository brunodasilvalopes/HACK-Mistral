async page => {
  const b = page.context().browser();
  if (!b) return 'no-browser';
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: '/Users/brunodasilvalopes/Outils-Master/HACKATHON/HACK-Mistral/video/rec', size: { width: 1280, height: 720 } } });
  const p = await ctx.newPage();
  await p.goto('file:///Users/brunodasilvalopes/Outils-Master/HACKATHON/HACK-Mistral/video/motion.html');
  await p.waitForTimeout(66500);
  await ctx.close();
  return 'ok';
}
