// 讀取 works/ 四個資料夾，組成首頁與瀏覽頁共用的作品清單。
window.loadWorks = async function () {
  "use strict";
  const api = "https://api.github.com/repos/Sinny-Hong/sinny-workspace/git/trees/main?recursive=1";
  const pattern = /^works\/(development|admin|teaching|hobby)\/[^/]+\.html$/i;
  const cacheKey = "sinny-workspace-files";
  const info = window.WORKSPACE_INFO || {};
  let paths;
  let live = true;

  try {
    const response = await fetch(api, { cache: "no-cache", signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    paths = (await response.json()).tree.map((node) => node.path).filter((path) => pattern.test(path));
    try { localStorage.setItem(cacheKey, JSON.stringify(paths)); } catch (_) { /* 無法儲存就略過 */ }
  } catch (error) {
    console.warn("讀不到 GitHub 檔案清單，改用上次或備援清單。", error);
    live = false;
    try { paths = JSON.parse(localStorage.getItem(cacheKey)); } catch (_) { paths = null; }
    if (!Array.isArray(paths)) paths = window.WORKSPACE_FALLBACK || [];
  }

  const works = await Promise.all(paths.map(async (path) => {
    const [, category, file] = path.split("/");
    const url = path.split("/").map(encodeURIComponent).join("/");
    const extra = info[file] || {};
    let title = extra.title;
    if (!title) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (response.ok) title = new DOMParser().parseFromString(await response.text(), "text/html").title.trim();
      } catch (_) { /* 用檔名代替 */ }
    }
    return { description: "", status: "", displayMode: "iframe", ...extra, id: file, category, url, title: title || file.replace(/\.html$/i, "") };
  }));

  works.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
  return { works: works.concat(window.WORKSPACE_LINKS || []), live };
};
