/**
 * Copyright (c) 2006-2024, JGraph Holdings Ltd
 * Copyright (c) 2006-2024, draw.io AG
 */
// null'ing of global vars need to be after init.js
window.ICONSEARCH_PATH = null;
window.ICON_SERVICE_PATH = null;

// Compact mode handling — placed early so it is ALWAYS installed even if a
// later block below fails to load (a parse/runtime error in one block used to
// stop PostConfig before this, leaving the tablet stuck in compact mode).
// - atlas keeps its compact layout ON (on every device) — draw.io's design.
// - STRAIGHT PHONES (device form "phone", passed as ?form= by the native side)
//   default to COMPACT: the menubar + toolbar collapse to a single compact
//   row, which is the right layout for a phone screen.
// - all other forms (foldables, tablet, 2in1) start NON-compact so the app
//   icon + filename title row shows like on PC (the original tablet "stuck in
//   compact" problem).
// - BUT the user's own toggle must keep working: draw.io's collapse/expand
//   button calls setCompactMode(!compactMode, true, ...) with remember === true,
//   while automatic calls (settings restore, theme change) pass no remember.
//   User toggles (remember === true) are respected and stored; automatic calls
//   respect a stored preference, else fall back to the per-form default.
// - Boot window: draw.io auto-clicks the toggle on short screens
//   (740 >= screen.height, i.e. phones in landscape) milliseconds after
//   App.main() — no human can tap before the UI renders. On a phone that
//   auto-click IS our compact default (unless the user previously expanded);
//   on every other form it is suppressed (non-compact).
(function() {
  // Device form injected by the native side as ?form= in the page URL.
  function deviceForm() {
    try {
      var m = /[?&]form=([^&]+)/.exec(window.location.search);
      if (m) {
        return m[1];
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function isPhone() {
    return deviceForm() === 'phone';
  }
  // Stored user preference (mxSettings.settings.compactMode), if any.
  function storedCompact() {
    try {
      if (typeof mxSettings !== 'undefined' && mxSettings.settings &&
          typeof mxSettings.settings.compactMode === 'boolean') {
        return mxSettings.settings.compactMode;
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  var bootTime = Date.now();
  var BOOT_WINDOW_MS = 5000;

  var orig = App.prototype.setCompactMode;
  function isAtlas() {
    try {
      return typeof Editor !== 'undefined' && Editor.currentTheme === 'atlas';
    } catch (e) {
      return false;
    }
  }
  App.prototype.setCompactMode = function(active, remember, delay) {
    if (isAtlas()) {
      orig.call(this, active, remember, delay);
      return;
    }
    var phone = isPhone();
    var stored = storedCompact();
    if (remember === true) {
      if (Date.now() - bootTime < BOOT_WINDOW_MS) {
        // Boot window: this remember=true call is the upstream short-screen
        // auto-click. On a straight phone it IS the compact default we want
        // (unless the user previously expanded); everywhere else suppress it.
        if (phone && stored !== false) {
          orig.call(this, true, remember, delay);
        } else {
          orig.call(this, false, remember, delay);
        }
        return;
      }
      // Real user toggle (collapse/expand button): respect and store it.
      orig.call(this, active, remember, delay);
      return;
    }
    // Automatic call (settings restore / theme switch / fullscreen button):
    // respect a stored preference, else default per form — compact on phones,
    // non-compact everywhere else.
    var def = stored !== null ? stored : phone;
    orig.call(this, def, remember, delay);
  };
  // One-shot cleanup after startup so a leftover geCompactMode from a previous
  // session never sticks on non-phone forms. Phones keep their compact
  // default. No interval: polling every second would fight the user's toggle.
  function clear() {
    var node = document.querySelector('.geEditor');
    if (node != null && !isAtlas() && !isPhone()) {
      node.classList.remove('geCompactMode');
      return true;
    }
    return false;
  }
  setTimeout(clear, 2000);
})();

// 1. Replace the "Open From" submenu with a single "Open..." item that
//    invokes the native file picker directly (no draw.io UI involved)
// 2. Same for "Import From": single "Import..." item via the native picker
(function() {
  var origAddSubmenu = Menus.prototype.addSubmenu;
  Menus.prototype.addSubmenu = function(key, menu, parent, label) {
    if (key === 'openFrom') {
      var self = this;
      return menu.addItem(mxResources.get('open') + '...', null, function() {
        self.editorUi.pickFile(App.MODE_DEVICE);
      }, parent);
    }
    if (key === 'importFrom') {
      var self2 = this;
      return menu.addItem(mxResources.get('import') + '...', null, function() {
        window.showOpenFilePicker().then(function(handles) {
          if (handles && handles.length > 0) {
            return handles[0].getFile();
          }
          return null;
        }).then(function(file) {
          if (file) {
            self2.editorUi.importFiles([file], null, null, self2.editorUi.maxImageSize);
          }
        }).catch(function(e) {
          if (e.name != 'AbortError') {
            self2.editorUi.handleError(e);
          }
        });
      }, parent);
    }
    return origAddSubmenu.apply(this, arguments);
  };
})();

// 3. Save / Save As: skip draw.io's own dialog (name/format/device), go
//    straight to the native file system. When there is no file handle yet,
//    ask the system picker first so the real filename is applied to the
//    title and the save-complete callback fires only after the real write.
(function() {
  App.prototype.saveFile = function(forceDialog, success) {
    var file = this.getCurrentFile();
    if (file != null) {
      if (file.fileHandle == null || file.invalidFileHandle) {
        var self = this;
        var name = file.getTitle();
        if (name != null && !/\.[^.\/]+$/.test(name)) {
          name = name + '.drawio';
        }
        this.showSaveFilePicker(function(fileHandle, desc) {
          file.invalidFileHandle = null;
          file.fileHandle = fileHandle;
          file.title = desc.name;
          file.desc = desc;
          file.editable = null;
          self.save(desc.name, success);
        }, null, this.createFileSystemOptions(name));
      } else {
        this.save(file.getTitle(), success);
      }
    }
  };
})();

// 5. Autosave off by default: manual Ctrl+S / save button only
(function() {
  if (typeof Editor !== 'undefined') {
    Editor.prototype.autosave = false;
  }
})();

// 4. Export (PNG/SVG/PDF): draw.io's own settings UI stays, but the final
//    export button writes via the native save dialog instead of <a download>
(function() {
  var origDoSaveLocalFile = EditorUi.prototype.doSaveLocalFile;
  EditorUi.prototype.doSaveLocalFile = function(data, filename, mimeType, base64Encoded, format, defaultExtension) {
    var self = this;
    if (mimeType == 'text/xml' &&
        !/(\.drawio)$/i.test(filename) && !/(\.xml)$/i.test(filename) &&
        !/(\.svg)$/i.test(filename) && !/(\.html)$/i.test(filename)) {
      filename = filename + '.' + ((defaultExtension != null) ? defaultExtension : 'drawio');
    }
    var blob = base64Encoded ? self.base64ToBlob(data, mimeType) : new Blob([data], { type: mimeType });
    window.showSaveFilePicker({
      suggestedName: filename,
      types: [{ description: 'file', accept: { 'application/octet-stream': ['*'] } }]
    }).then(function(handle) {
      return handle.createWritable();
    }).then(function(writable) {
      return writable.write(blob).then(function() { return writable.close(); });
    }).catch(function(e) {
      if (e.name != 'AbortError') {
        self.handleError(e);
      }
    });
  };
})();

// Hide cloud collaboration buttons (Share/Collaborate/User) not available offline
// and strip draw.io orange logo background to avoid startup flash
(function() {
  var style = document.createElement('style');
  style.textContent = '.geButtonContainer { display: none !important; }' +
    '.geAppIcon { background-color: transparent !important; }';
  document.head.appendChild(style);
})();

// Help menu: keep only keyboard shortcuts + about (remove search/quick start/
// desktop download/support, which need network or are irrelevant here).
// Keyboard shortcuts opens a popup with our shortcut image + close button.
(function() {
  var origPut = Menus.prototype.put;
  Menus.prototype.put = function(key, menu) {
    if (key === 'help') {
      var self = this;
      menu = new Menu(function(m, parent) {
        var ui = self.editorUi;
        m.addItem(mxResources.get('keyboardShortcuts'), null, function() {
          try {
            var div = document.createElement('div');
            div.style.cssText = 'text-align:center;padding:10px;overflow:auto;';
            var img = document.createElement('img');
            img.src = 'images/shortcuts.svg';
            img.style.cssText = 'max-width:100%;max-height:calc(100vh - 160px);display:block;margin:0 auto;';
            div.appendChild(img);
            var closeBtn = document.createElement('button');
            closeBtn.textContent = mxResources.get('close');
            closeBtn.style.cssText = 'margin-top:12px;padding:6px 28px;cursor:pointer;';
            closeBtn.onclick = function() { ui.hideDialog(); };
            div.appendChild(closeBtn);
            var w = Math.min(1100, Math.round((window.innerWidth || 800) * 0.86));
            var h = Math.min(820, Math.round((window.innerHeight || 600) * 0.88));
            ui.showDialog(div, w, h, true, false);
          } catch (e) {
            ui.actions.get('keyboardShortcuts').funct();
          }
        }, parent);
        m.addSeparator(parent);
        // Graphcraft: feedback entry — shows the QQ group for issues/discussion.
        m.addItem('问题反馈', null, function() {
          var div = document.createElement('div');
          div.style.cssText = 'text-align:center;padding:26px 20px 20px;line-height:1.8;font-size:14px;';
          div.innerHTML =
            '<div style="font-size:16px;font-weight:bold;margin-bottom:10px;">问题反馈与交流</div>' +
            '<div style="font-size:22px;font-weight:bold;letter-spacing:1px;' +
            'color:var(--primary-color, #0d7eff);">QQ群:344958243</div>' +
            '<div style="color:var(--secondary-color);margin-top:12px;font-size:12px;">' +
            '使用中遇到问题可在此反馈,也欢迎加入交流群讨论</div>';
          var closeBtn = document.createElement('button');
          closeBtn.textContent = mxResources.get('close');
          closeBtn.style.cssText = 'margin-top:18px;padding:6px 32px;cursor:pointer;';
          closeBtn.onclick = function() { ui.hideDialog(); };
          div.appendChild(closeBtn);
          var w = Math.min(420, Math.round((window.innerWidth || 800) * 0.8));
          var h = Math.min(300, Math.round((window.innerHeight || 600) * 0.5));
          ui.showDialog(div, w, h, true, false);
        }, parent);
        m.addSeparator(parent);
        m.addItem('v' + (EditorUi.VERSION || '1.0.0'), null, function() {
          ui.actions.get('about').funct();
        }, parent);
      });
    }
    return origPut.call(this, key, menu);
  };
})();

// About dialog: keep draw.io's official info/links but add AGPL-3.0 compliance
// (attribution, modification notice, source availability). Replaces the stock
// draw.io about action.
(function() {
  var origInit = App.prototype.init;
  App.prototype.init = function() {
    origInit.apply(this, arguments);
    var self = this;
    try {
      var about = this.actions.get('about');
      if (about != null) {
        about.funct = function() {
          var ui = self;
          var div = document.createElement('div');
          div.style.cssText = 'text-align:left;padding:16px 20px;line-height:1.7;font-size:13px;overflow:auto;';
          var ver = (EditorUi.VERSION || '1.0.0');
          div.innerHTML =
            '<div style="font-size:16px;font-weight:bold;margin-bottom:4px;">Graphcraft</div>' +
            '<div style="color:var(--secondary-color);margin-bottom:10px;">基于 draw.io v' + ver + ' 移植</div>' +
            '<div>本应用包含开源软件 draw.io。</div>' +
            '<div>draw.io 版权 © 2006-2024 JGraph Ltd / draw.io AG,采用 GNU AGPL-3.0 许可。</div>' +
            '<div style="margin-top:10px;">本应用遵循 AGPL-3.0,适配内容:</div>' +
            '<div style="margin-left:14px;">· 离线本地化,去除云端服务,文件使用系统原生选择器</div>' +
            '<div style="margin-left:14px;">· 沉浸式窗口,三键避让,各主题布局适配</div>' +
            '<div style="margin-left:14px;">· 深色模式跟随系统</div>' +
            '<div style="margin-left:14px;">· 未保存草稿与退出确认</div>' +
            '<div style="margin-left:14px;">· 触屏拖拽窗口</div>' +
            '<div style="margin-top:10px;">本应用开源地址:gitee.com/kehahn/Graphcraft</div>' +
            '<div>AGPL-3.0 许可:gnu.org/licenses/agpl-3.0.html</div>';
          var closeBtn = document.createElement('button');
          closeBtn.textContent = mxResources.get('close');
          closeBtn.style.cssText = 'display:block;margin:16px auto 0;padding:6px 32px;cursor:pointer;';
          closeBtn.onclick = function() { ui.hideDialog(); };
          div.appendChild(closeBtn);
          var w = Math.min(560, Math.round((window.innerWidth || 800) * 0.9));
          var h = Math.min(420, Math.round((window.innerHeight || 600) * 0.72));
          ui.showDialog(div, w, h, true, false);
        };
      }
    } catch (e) {
      // ignore
    }
  };
})();

// Device mode via native mechanism: App.mode = urlParams.mode || getStoredMode().
// urlParams.mode must stay null so App.checkDrafts runs on startup, so we make
// getStoredMode return the device mode instead of using a URL parameter.
(function() {
  App.getStoredMode = function() {
    return App.MODE_DEVICE;
  };
})();

// Push the modified state to the native side over the WebMessagePort.
// DrawioFile.prototype.setModified is draw.io's single state entry point:
// fileChanged() -> setModified(true) on every edit, save -> setModified(false),
// so overriding it gives accurate change notifications.
(function() {
  function sendModified(m) {
    try {
      var p = window.__ohosPort;
      if (p) {
        p.postMessage(JSON.stringify({ evt: 'modified', value: m ? 1 : 0 }));
      }
    } catch (e) {
      // ignore
    }
  }
  var origSetModified = DrawioFile.prototype.setModified;
  DrawioFile.prototype.setModified = function(value) {
    origSetModified.call(this, value);
    try {
      var m = !!(value && this.ui != null && !this.ui.isDiagramEmpty());
      sendModified(m);
    } catch (e) {
      // ignore
    }
  };
})();

// Expose the app instance for the native close guard (draft removal).
(function() {
  var origInit2 = App.prototype.init;
  App.prototype.init = function() {
    origInit2.apply(this, arguments);
    window.__ui = this;
  };
})();

// Autosave drafts: write a draft (IndexedDB) shortly after any change so
// that unsaved work can be restored on next launch (draw.io checks orphan
// drafts on startup via App.checkDrafts).
(function() {
  var origInit = App.prototype.init;
  App.prototype.init = function() {
    origInit.apply(this, arguments);
    var self = this;
    var timer = null;
    try {
      var graph = this.editor.graph;
      graph.model.addListener(mxEvent.CHANGE, function() {
        var file = self.getCurrentFile();
        if (file != null && file.isModified()) {
          if (timer) {
            clearTimeout(timer);
          }
          timer = setTimeout(function() {
            try {
              file.saveDraft();
            } catch (e) {
              // ignore
            }
          }, 2000);
        }
      });
    } catch (e) {
      // ignore
    }
  };
})();

// Disable offline mode: ArkWeb reports navigator.onLine=false which trims
// features (help menu, shape library previews). Report online like the web app.
(function() {
  try {
    Object.defineProperty(navigator, 'onLine', {
      get: function() { return true; },
      configurable: true
    });
  } catch (e) {
    // ignore
  }
  if (typeof EditorUi !== 'undefined') {
    EditorUi.prototype.isOffline = function() { return false; };
  }
})();

// App icon at the top-left of the draw.io menubar:
// replace draw.io's logo (geAppIcon background = Editor.logoImage) with ours,
// and the atlas small logo (geSmallAppIcon <img>) too; strip the orange/yellow
// background, keep aspect ratio, remove the click-through link.
(function() {
  if (typeof Editor !== 'undefined') {
    Editor.logoImage = 'images/icon.png';
  }
  function isAtlas() {
    // Only trust Editor.currentTheme. The .geAtlas DOM fallback mis-detected
    // (a leftover .geAtlas node made classic mode keep compact / skip the icon
    // replacement on some devices).
    try {
      return typeof Editor !== 'undefined' && Editor.currentTheme === 'atlas';
    } catch (e) {
      return false;
    }
  }
  function fixIcon() {
    var done = false;
    // Normal menubar logo (background image). In atlas the top-left logo is the
    // small <img> below and the .geAppIcon sits elsewhere in the menubar, so we
    // must not replace (or it adds a second icon).
    if (!isAtlas()) {
      var icon = document.querySelector('.geAppIcon');
      if (icon != null) {
        icon.style.backgroundImage = "url('images/icon.png')";
        icon.style.backgroundSize = 'contain';
        icon.style.backgroundPosition = 'center center';
        icon.style.backgroundColor = 'transparent';
        icon.style.cursor = 'default';
        icon.style.pointerEvents = 'none';
        icon.onclick = null;
        icon.setAttribute('data-ohos-icon', '1');
        done = true;
      }
    }
    // Atlas uses a small <img class="geSmallAppIcon"> (yellow draw.io logo).
    // pointer-events:none blocks the click-through (mxEvent listener cannot be
    // removed by setting onclick = null).
    var small = document.querySelector('.geSmallAppIcon');
    if (small != null) {
      small.src = 'images/icon.png';
      small.title = 'Graphcraft';
      small.style.cursor = 'default';
      small.style.pointerEvents = 'none';
      small.onclick = null;
      small.setAttribute('data-ohos-icon', '1');
      done = true;
    }
    return done;
  }
  function apply() {
    if (!fixIcon()) {
      setTimeout(apply, 500);
    }
  }
  setTimeout(apply, 2000);
})();

// Hide items that are dead or confusing in this single-window offline app:
// - synchronize/share: cloud actions, integrations disabled
// - rename/makeCopy: handled by the native file manager
(function() {
  if (typeof Menus !== 'undefined') {
    Menus.prototype.hiddenMenuItems = {
      'synchronize': true,
      'rename': true,
      'makeCopy': true,
      'share': true
    };
  }
})();

// Local files in the "Open Recent" menu. draw.io deliberately never records
// device (local) files in its recent list, but our files are all local, so we
// record them ourselves (keyed by the native file uri) and teach loadFile to
// reopen them through the native bridge.
(function() {
  var origFileLoaded = EditorUi.prototype.fileLoaded;
  EditorUi.prototype.fileLoaded = function() {
    origFileLoaded.apply(this, arguments);
    try {
      var f = this.getCurrentFile();
      if (f != null && f.getMode() === App.MODE_DEVICE) {
        var uri = (f.fileHandle != null && f.fileHandle.uri) ? f.fileHandle.uri : null;
        if (uri != null) {
          this.addRecent({ id: uri, title: f.getTitle(), mode: f.getMode() });
        }
      }
    } catch (e) {
      // ignore
    }
  };

  // The "Open Recent" menu calls editorUi.loadFile(id), which resolves to
  // App.prototype.loadFile (not EditorUi's) -- that one looks the id up
  // against cloud services and fails for our native file:// uri. Intercept
  // device uris here and reopen them through the native bridge.
  var origAppLoadFile = App.prototype.loadFile;
  App.prototype.loadFile = function(id, sameWindow, file, success, force) {
    if (typeof id === 'string' && id.indexOf('file://') === 0 && file == null) {
      var self = this;
      var name = 'drawing.drawio';
      try {
        name = decodeURIComponent(id.substring(id.lastIndexOf('/') + 1));
      } catch (e) {
        // keep default name
      }
      window.__ohosFileApi('read', { uri: id }).then(function(data) {
        var bin = atob(data.content);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        var file2 = new File([bytes], name, { lastModified: Date.now() });
        self.openFiles([file2], false, function() {
          if (success != null) { success(); }
        });
      }).catch(function(e) {
        self.handleError(e, mxResources.get('errorLoadingFile'));
      });
      return;
    }
    return origAppLoadFile.apply(this, arguments);
  };
})();

// "Open Recent" items: show the absolute uri instead of "title (device)".
(function() {
  var origPut = Menus.prototype.put;
  Menus.prototype.put = function(key, menu) {
    if (key === 'openRecent') {
      var ui = this.editorUi;
      menu = new Menu(function(m, parent) {
        var recent = ui.getRecent();
        if (recent != null) {
          for (var i = 0; i < recent.length; i++) {
            (function(entry) {
              var label = (entry.id != null) ? entry.id : entry.title;
              try {
                label = decodeURIComponent(label);
              } catch (e) {
                // keep as-is
              }
              // Strip the picker scheme prefix (file://docs/...) -> real path
              label = label.replace(/^file:\/\/docs/, '').replace(/^file:\/\/download/, '').replace(/^file:\/\/desktop/, '');
              m.addItem(label, null, function() {
                ui.loadFile(entry.id);
              }, parent);
            })(recent[i]);
          }
          m.addSeparator(parent);
        }
        m.addItem(mxResources.get('reset'), null, function() {
          ui.resetRecent();
        }, parent);
      });
    }
    return origPut.call(this, key, menu);
  };
})();

// Remove the bottom-right GitHub logo that links to the upstream repo
// (not relevant for an offline packaged app). Use a CSS rule so it stays
// hidden even when draw.io rebuilds the element on theme switch.
(function() {
  // The CSS rule persists for elements draw.io re-creates on theme switch, so
  // no JS polling is needed. It targets only the logo <a>, NOT its parent
  // container (which also holds the page-tab bar).
  var style = document.createElement('style');
  style.textContent = 'a[href="https://github.com/jgraph/drawio"] { display: none !important; }';
  document.head.appendChild(style);
})();

// Simple/minimal theme: hide the "共享" (share) button; make the red "unsaved"
// status fully visible.
(function() {
  var style = document.createElement('style');
  style.textContent = 'a.geButton[title="共享"] { display: none !important; }' +
    '.geSimple:not(.geSketch) .geStatus { overflow: visible !important; }' +
    '.geSimple:not(.geSketch) .geStatus>* { overflow: visible !important; }' +
    '.geSimple:not(.geSketch) .geStatus>div { max-width: none !important; }';
  document.head.appendChild(style);
})();

// Simple (简易) theme: the right button group [red status + 绘图 + 格式] is
// right-anchored (justify-content:flex-end + flex-grow:0.5 + margin-left:auto
// on its containers), leaving a big gap after the left buttons and pushing the
// red status under the window keys. Reorder the red status right after 格式,
// neutralize right-anchored flex containers up the chain, and shift the whole
// group left (transform) to close the gap. Only active in the simple theme;
// every style change is recorded and restored when leaving it, so classic and
// minimal themes stay untouched.
(function() {
  // Records original inline values before we change them, so we can restore
  // exactly what we set (and nothing we didn't set).
  var touched = [];

  function applyStyle(el, prop, val) {
    if (el.style[prop] === val) { return; }
    var found = false;
    for (var i = 0; i < touched.length; i++) {
      if (touched[i].el === el && touched[i].prop === prop) { found = true; break; }
    }
    if (!found) {
      touched.push({ el: el, prop: prop, val: el.style[prop] });
    }
    el.style[prop] = val;
  }

  function restoreAll() {
    for (var i = 0; i < touched.length; i++) {
      touched[i].el.style[touched[i].prop] = touched[i].val;
    }
    touched = [];
  }

  function isSimple() {
    try {
      return typeof Editor !== 'undefined' && Editor.currentTheme === 'simple';
    } catch (e) {
      return false;
    }
  }

  function findBtn(keyword) {
    // Menu buttons can be <div> (addMenu) while toolbar buttons are <a>, so
    // match any .geButton by title.
    var btns = document.querySelectorAll('.geButton');
    for (var i = 0; i < btns.length; i++) {
      var t = btns[i].getAttribute('title') || '';
      var r = btns[i].getBoundingClientRect();
      if (t.indexOf(keyword) === 0 && r.width > 0 && r.height > 0) {
        return btns[i];
      }
    }
    return null;
  }

  function findStatus() {
    var all = document.querySelectorAll('.geStatus');
    for (var i = 0; i < all.length; i++) {
      if (all[i].offsetWidth > 0) { return all[i]; }
    }
    return all.length > 0 ? all[0] : null;
  }

  function isRightAnchored(cs) {
    return cs.justifyContent === 'flex-end' ||
      cs.justifyContent.indexOf('end') >= 0 ||
      (cs.flexGrow !== '0' && cs.flexGrow !== '') ||
      cs.marginLeft === 'auto' ||
      cs.marginLeft.indexOf('auto') >= 0;
  }

  var lastFmt = null;
  var lastGs = null;
  var applied = false;

  function fix() {
    try {
      if (!isSimple()) {
        restoreAll();
        lastFmt = lastGs = null;
        applied = false;
        return;
      }
      // Cheap short-circuit: once the group is fixed and in place, skip all
      // layout reads (findBtn/findStatus/getComputedStyle force synchronous
      // reflow). This makes the 500ms tick ~free while idle.
      if (applied && lastFmt != null && lastGs != null &&
          lastFmt.isConnected && lastGs.isConnected &&
          lastFmt.nextSibling === lastGs &&
          lastFmt.style.transform !== '') {
        return;
      }
      var fmt = findBtn('格式');
      var gs = findStatus();
      if (fmt == null || gs == null) { return; }

      // 1) red status -> right after 格式 (in-flow DOM reorder), only when the
      //    position is actually wrong (avoids layout thrash / feedback loops).
      try {
        if (gs.parentNode !== fmt.parentNode) {
          fmt.parentNode.appendChild(gs);
        }
        if (fmt.nextSibling !== gs) {
          fmt.parentNode.insertBefore(gs, fmt.nextSibling);
        }
      } catch (e) {
        // ignore
      }

      // 2) neutralize right-anchored flex containers up the chain so the right
      //    group packs tight. Only inspect Element nodes (nodeType 1) —
      //    getComputedStyle throws on the document node.
      var n = fmt;
      for (var i = 0; i < 6 && n != null && n.nodeType === 1; i++) {
        var cs = getComputedStyle(n);
        if (cs.display.indexOf('flex') >= 0 && isRightAnchored(cs)) {
          applyStyle(n, 'flexGrow', '0');
          applyStyle(n, 'justifyContent', 'flex-start');
          applyStyle(n, 'marginLeft', '0');
        }
        n = n.parentNode;
      }

      // 3) shift the whole right group [绘图 格式 未保存] left by the reserved
      //    window-key width (--ohos-title-pad), so it clears the keys without a
      //    hard-coded pixel offset.
      var SHIFT = 'calc(-1 * var(--ohos-title-pad, 8px))';
      var draw = findBtn('绘图');
      if (draw != null) { applyStyle(draw, 'transform', 'translateX(' + SHIFT + ')'); }
      if (fmt != null) { applyStyle(fmt, 'transform', 'translateX(' + SHIFT + ')'); }
      if (gs != null) { applyStyle(gs, 'transform', 'translateX(' + SHIFT + ')'); }

      // 4) keep the alert fully visible (height:auto cancels .geStatus's
      //    height:100%, which would otherwise span the whole window).
      applyStyle(gs, 'height', 'auto');

      // Remember what we fixed so the next tick can short-circuit.
      lastFmt = fmt;
      lastGs = gs;
      applied = true;
    } catch (e) {
      // ignore
    }
  }

  // No MutationObserver: fix() mutates the DOM (status reorder), which would
  // fire a subtree observer and loop. A 500ms interval is enough to catch
  // theme switches and relayouts.
  setTimeout(fix, 2000);
  setInterval(fix, 500);
})();




