document.getElementById('open').addEventListener('click', async ()=>{
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  if(tab) chrome.scripting.executeScript({target:{tabId:tab.id},files: ['content-script.js']});
  window.close();
});
