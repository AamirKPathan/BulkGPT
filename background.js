chrome.action.onClicked.addListener((tab) => {
  if(!tab?.id) return;
  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      if(window.__bulkgpt_showPanel) try{ window.__bulkgpt_showPanel(); }catch(e){}
      else {
        // fallback: try to create panel by dispatching an event
        document.dispatchEvent(new CustomEvent('bulkgpt-show'));
      }
    }
  }).catch(()=>{});
});
