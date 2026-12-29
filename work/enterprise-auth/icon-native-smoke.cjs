const {app,nativeImage}=require('electron');
const {resolve}=require('node:path');
app.whenReady().then(()=>{
  for(const file of ['icon_windows.png','icon.png','icon.ico','icon_installer.ico']){
    const image=nativeImage.createFromPath(resolve(__dirname,'../../packages/desktop/build',file));
    if(image.isEmpty())throw new Error(`Empty image: ${file}`);
    console.log(JSON.stringify({file,size:image.getSize(),scales:image.getScaleFactors()}));
  }
  app.quit();
}).catch(e=>{console.error(e.message);app.exit(1)});
