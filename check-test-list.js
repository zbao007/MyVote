// add-test-page 实现阶段抽取测试（不进 war：位于仓库根，非 src/main/webapp）
// 从 src/main/webapp/test-list.html 抽取页内脚本，在 vm 中以桩 jQuery 执行，
// 断言 ATP-SCN-001~009 的页面侧行为。预期值来自 specs.md 场景（六区域骨架、
// 8~12 条、六字段、odd 类、alert 文案、跳转目标、兜底值）与设计决策（标题「测试列表页」），
// 不依赖实现算法。
// 用法：node check-test-list.js（工作目录为本仓库根）
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const PAGE = path.join(__dirname, "src", "main", "webapp", "test-list.html");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok - " + name);
}

// 页面尚不存在时此处抛 ENOENT。按项目惯例（见 check-test-data.js 头注释），
// 目标页面缺失即目标行为缺失，判定为有效红灯，不属于环境失败。
const html = fs.readFileSync(PAGE, "utf8");

// ---- ATP-SCN-002 / ATP-SCN-009 静态结构断言（ATP-REQ-001）----
check("SCN-002 六区域齐全：header/navbar/loginuser/vote/list/footer", () => {
  for (const id of ['id="header"', 'id="navbar"', 'id="loginuser"', 'id="vote"', 'id="list"', 'id="footer"']) {
    assert(html.includes(id), "缺少 " + id);
  }
});

check("SCN-002 外链 CSS 仅 css/style.css，外链脚本仅 js/jquery.min.js，无新增资源", () => {
  assert.strictEqual((html.match(/<link\b/g) || []).length, 1, "link 标签数应为 1");
  assert(html.includes('href="css/style.css"'), "应引用 css/style.css");
  assert.strictEqual((html.match(/<script src=/g) || []).length, 1, "外链脚本数应为 1");
  assert(html.includes('src="js/jquery.min.js"'), "应引用 js/jquery.min.js");
});

check("SCN-009 导航含指向 manage.html 的「返回列表」链接；页脚含版权；标题为「测试列表页」", () => {
  assert(/<a\s+href="manage\.html"\s*>返回列表<\/a>/.test(html), "应含指向 manage.html 的「返回列表」链接");
  assert(html.includes("源辰信息"), "页脚版权缺失");
  assert(html.includes("<title>测试列表页</title>"), "title 应为 测试列表页");
});

const m = html.match(/<script type="text\/javascript">([\s\S]*?)<\/script>/);
assert(m, "页面中应存在 type=\"text/javascript\" 的内联脚本块");
const scriptSrc = m[1];

// ---- 桩 jQuery：捕获各选择器的 html/empty 写入、ajax 配置、ready 回调、alert 与跳转 ----
function makeSandbox() {
  const store = {};
  const sandbox = {
    alertCalls: [],
    location: { href: "" },
    console: console,
    Math: Math,
  };
  sandbox.alert = function (msg) { sandbox.alertCalls.push(String(msg)); };
  const $ = function (arg) {
    if (typeof arg === "function") { sandbox.__ready = arg; return; }
    const sel = arg;
    if (!store[sel]) store[sel] = { htmlValue: "", emptied: 0, htmlCalls: 0 };
    return {
      html: function (v) {
        if (v === undefined) return store[sel].htmlValue;
        store[sel].htmlValue = String(v);
        store[sel].htmlCalls++;
      },
      empty: function () {
        store[sel].emptied++;
        store[sel].htmlValue = "";
      },
    };
  };
  $.ajax = function (config) { sandbox.__ajax = config; };
  sandbox.$ = $;
  sandbox.__store = store;
  vm.createContext(sandbox);
  vm.runInContext(scriptSrc, sandbox);
  return sandbox;
}

function countLi(listHtml) {
  return (listHtml.match(/<li[ >]/g) || []).length;
}

// ---- ATP-SCN-001 / ATP-SCN-003 已登录：POST JSON 校验，code=1 显示用户名并渲染列表 ----
check("SCN-001/003 校验为 POST voteSubject_getLoginUser.action(JSON)；code=1 显示 uname 并渲染列表", () => {
  const sb = makeSandbox();
  sb.__ready();
  assert.strictEqual(sb.__ajax.type, "post", "ajax 应为 POST");
  assert.strictEqual(sb.__ajax.url, "voteSubject_getLoginUser.action", "ajax 地址");
  assert.strictEqual(sb.__ajax.dataType, "json", "ajax dataType 应为 json");
  sb.__ajax.success({ code: 1, obj: { uname: "列表用户" } });
  assert.strictEqual(sb.__store["#loginuser"].htmlValue, "列表用户", "导航条应显示 uname");
  assert(sb.__store["#list"] && sb.__store["#list"].htmlValue !== "", "已登录应渲染列表");
});

// ---- ATP-SCN-004 未登录：alert + 跳转，列表不被触碰 ----
check("SCN-004 code!=1 时 alert「你还没有登录」并跳 login.html，不写 #list", () => {
  const sb = makeSandbox();
  sb.__ready();
  sb.__ajax.success({ code: 0 });
  assert.deepStrictEqual(sb.alertCalls, ["你还没有登录"], "alert 文案");
  assert.strictEqual(sb.location.href, "login.html", "跳转目标");
  assert.strictEqual(sb.__store["#list"], undefined, "未登录不应触碰 #list");
});

// ---- ATP-SCN-005 校验请求失败：静默，无提示、无跳转、不触碰列表 ----
check("SCN-005 校验请求失败（success 回调未触发）时无弹错、无跳转、#list 保持为空", () => {
  const sb = makeSandbox();
  sb.__ready();
  // 模拟网络异常/非 JSON：页面不触发 success 回调，也不应有其他分支动作
  assert.deepStrictEqual(sb.alertCalls, [], "不应弹出提示框");
  assert.strictEqual(sb.location.href, "", "不应发生跳转");
  assert.strictEqual(sb.__store["#list"], undefined, "不应触碰 #list");
});

// ---- ATP-SCN-006 条目结构与数量：缩略图 / h4 / 两行 .info / 偶数 odd / 8~12 条 ----
check("SCN-006 每条 li 含 images/1.jpg、h4、两行 .info，偶数索引带 odd，条数 8~12", () => {
  const sb = makeSandbox();
  sb.__ready();
  sb.__ajax.success({ code: 1, obj: { uname: "u" } });
  const listHtml = sb.__store["#list"].htmlValue;
  const segs = listHtml.split("<li").slice(1);
  assert(segs.length >= 8 && segs.length <= 12, "条目数应在 8~12，实际 " + segs.length);
  segs.forEach((seg, i) => {
    assert(seg.includes('src="images/1.jpg"'), "第 " + i + " 条缺缩略图");
    assert(seg.includes("<h4>"), "第 " + i + " 条缺 h4 名称");
    assert.strictEqual((seg.match(/class="info"/g) || []).length, 2, "第 " + i + " 条应有两行 .info");
    if (i % 2 === 0) assert(seg.startsWith(' class="odd"'), "第 " + i + " 条（偶数索引）应带 odd");
    else assert(!seg.startsWith(' class="odd"'), "第 " + i + " 条（奇数索引）不应带 odd");
  });
});

// ---- ATP-SCN-007 兜底：字段缺失/类型异常时用固定兜底值，不抛错 ----
check("SCN-007 缺失或异常字段使用兜底值（TC-0000 等）且不抛错", () => {
  const sb = makeSandbox();
  sb.renderTestMocks([
    {},
    { id: 123, name: null, category: "", value: -1.5, description: undefined },
  ]);
  const out = sb.__store["#list"].htmlValue;
  for (const fb of ["TC-0000", "未命名条目", "未分类", "未知状态", "数值：0", "暂无描述"]) {
    assert(out.includes(fb), "缺少兜底值 " + fb);
  }
});

// ---- ATP-SCN-008 连续两次渲染：先清空再写入，无上一批残留 ----
check("SCN-008 重复渲染各先 empty 一次再写入一次，第二批条数仍在 8~12", () => {
  const sb = makeSandbox();
  sb.__ready();
  sb.__ajax.success({ code: 1, obj: { uname: "u" } });
  sb.__ajax.success({ code: 1, obj: { uname: "u" } });
  const st = sb.__store["#list"];
  assert.strictEqual(st.emptied, 2, "两次渲染各应先清空一次，实际 " + st.emptied);
  assert.strictEqual(st.htmlCalls, 2, "两次渲染各应写入一次，实际 " + st.htmlCalls);
  const n = countLi(st.htmlValue);
  assert(n >= 8 && n <= 12, "第二批条数应在 8~12，实际 " + n);
});

console.log("passed " + passed + " checks");