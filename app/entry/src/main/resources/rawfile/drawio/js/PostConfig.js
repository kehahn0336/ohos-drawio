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

  // Graceful fallback for read-only / ungranted external files: if writing back
  // to the original URI fails with EACCES, clear the handle and prompt the
  // native Save As picker so the user never loses edits.
  if (typeof LocalFile !== 'undefined' && typeof LocalFile.prototype.saveFile === 'function') {
    var origLocalSaveFile = LocalFile.prototype.saveFile;
    LocalFile.prototype.saveFile = function(title, revision, success, error, useCurrentData, unloading, overwrite) {
      var file = this;
      var wrappedError = function(err) {
        var msg = (err && err.message) ? String(err.message) : String(err || '');
        if (!unloading && msg.indexOf('EACCES') >= 0 && file.fileHandle != null && file.ui != null) {
          file.fileHandle = null;
          file.invalidFileHandle = true;
          file.ui.saveFile(true, success);
          return;
        }
        if (error != null) {
          error(err);
        }
      };
      return origLocalSaveFile.call(this, title, revision, success, wrappedError, useCurrentData, unloading, overwrite);
    };
  }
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

// 4b. Export -> PDF: build a diagram-only HTML page (single or multi-page,
//     mirroring EditorUi.prototype.print's offscreen temporary-graph loop) and
//     hand it to the native side, which serves it via pdfSchemeHandler and
//     calls ArkWeb's createPdf (vector print-to-PDF, no editor chrome).
//     Also intercepts ExportDialog.exportFile for "Export as -> Advanced -> PDF".
(function() {
  var MAX_PDF_PX = 19000; // ~198 in at 96 DPI (PDF spec max is 200 in)

  function getSvgSize(svg) {
    var vb = svg.getAttribute('viewBox');
    if (vb) {
      var parts = vb.trim().split(/[\s,]+/);
      if (parts.length === 4) {
        var vw = parseFloat(parts[2]);
        var vh = parseFloat(parts[3]);
        if (vw > 0 && vh > 0) {
          return { w: vw, h: vh };
        }
      }
    }
    var w = parseFloat(svg.getAttribute('width'));
    var h = parseFloat(svg.getAttribute('height'));
    return {
      w: (w > 0 && isFinite(w)) ? w : 0,
      h: (h > 0 && isFinite(h)) ? h : 0
    };
  }

  function prefixSvgIds(svgXml, prefix) {
    // Collect local id definitions and rewrite references so multi-page SVGs
    // in one HTML document never collide on clipPath/gradient/filter IDs.
    var ids = {};
    var hasAny = false;
    svgXml.replace(/\bid="([^"]+)"/g, function(_, id) {
      ids[id] = true;
      hasAny = true;
      return '';
    });
    if (!hasAny) {
      return svgXml;
    }
    return svgXml
      .replace(/\bid="([^"]+)"/g, function(m, id) {
        return ids[id] ? ('id="' + prefix + id + '"') : m;
      })
      .replace(/url\(#([^)'"]+)\)/g, function(m, id) {
        return ids[id] ? ('url(#' + prefix + id + ')') : m;
      })
      .replace(/((?:xlink:)?href=")#([^"]+)"/g, function(m, attr, id) {
        return ids[id] ? (attr + '#' + prefix + id + '"') : m;
      });
  }

  function renderGraphPageToSvg(editorUi, page, pageIndex, totalPages, opts) {
    var mainGraph = editorUi.editor.graph;
    var isCurrent = (page == null || page === editorUi.currentPage);
    var targetGraph = isCurrent ? mainGraph : null;

    if (targetGraph == null) {
      targetGraph = editorUi.createTemporaryGraph(mainGraph.stylesheet);
      targetGraph.shapeForegroundColor = mainGraph.shapeForegroundColor;
      targetGraph.shapeBackgroundColor = mainGraph.shapeBackgroundColor;
      targetGraph.container.style.cssText =
        'position:absolute;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;';

      if (page.root == null) {
        editorUi.updatePageRoot(page);
      }

      var pv = true;
      var mathEnabled = false;
      var shadowVisible = false;
      var bg = null;
      var bgImage = null;

      if (page.viewState != null) {
        pv = page.viewState.pageVisible;
        mathEnabled = page.viewState.mathEnabled;
        shadowVisible = page.viewState.shadowVisible;
        bg = page.viewState.background;
        bgImage = page.viewState.backgroundImage;
        if (page.viewState.pageFormat != null) {
          targetGraph.pageFormat = page.viewState.pageFormat;
        }
        if (page.viewState.gridSize != null) {
          targetGraph.gridSize = page.viewState.gridSize;
        }
        targetGraph.hiddenTags = page.viewState.hiddenTags || [];
      }

      if (bgImage != null && bgImage.originalSrc != null && editorUi.createImageForPageLink) {
        bgImage = editorUi.createImageForPageLink(bgImage.originalSrc, page);
      }

      targetGraph.background = bg;
      targetGraph.backgroundImage = (bgImage != null) ?
        new mxImage(bgImage.src, bgImage.width, bgImage.height, bgImage.x, bgImage.y) : null;
      targetGraph.pageVisible = pv;
      targetGraph.mathEnabled = mathEnabled;
      targetGraph.shadowVisible = shadowVisible;

      var origGetBounds = targetGraph.getGraphBounds;
      targetGraph.getGraphBounds = function() {
        var bounds = origGetBounds.apply(this, arguments);
        var img = this.backgroundImage;
        if (img != null && img.width != null && img.height != null) {
          var t = this.view.translate;
          var s = this.view.scale;
          bounds = mxRectangle.fromRectangle(bounds);
          bounds.add(new mxRectangle(
            (t.x + img.x) * s, (t.y + img.y) * s,
            img.width * s, img.height * s));
        }
        return bounds;
      };

      var origGetGlobalVar = targetGraph.getGlobalVariable;
      targetGraph.getGlobalVariable = function(name) {
        if (name === 'page') {
          return page.getName();
        } else if (name === 'pagenumber') {
          return pageIndex + 1;
        } else if (name === 'pagecount') {
          return totalPages;
        }
        return origGetGlobalVar.apply(this, arguments);
      };

      document.body.appendChild(targetGraph.container);
      targetGraph.model.setRoot(page.root);
    }

    var origLightDark = mxUtils.lightDarkColorSupported;
    var origPreferDark = mxUtils.preferDarkColor;
    try {
      var bgColor = targetGraph.background;
      if (bgColor == null || bgColor === '' || bgColor === mxConstants.NONE) {
        bgColor = opts.bg;
      }
      if (opts.transparent) {
        bgColor = null;
      } else if (bgColor == null || bgColor === '' || bgColor === mxConstants.NONE) {
        bgColor = '#ffffff';
      }

      // Resolve adaptive light-dark() colors to light for standard white/paper PDFs
      // so dark-mode UI does not produce white-on-white strokes/text.
      var useLightTheme = (bgColor == null || bgColor === '#ffffff' || bgColor === '#fff' ||
        bgColor === 'white');
      if (useLightTheme) {
        mxUtils.lightDarkColorSupported = false;
        mxUtils.preferDarkColor = false;
      }

      var scale = (opts.scale != null && opts.scale > 0 && isFinite(opts.scale)) ? opts.scale : 1;
      var border = (opts.border != null && opts.border >= 0 && isFinite(opts.border)) ? opts.border : 10;
      var ignoreSel = !isCurrent || opts.ignoreSelection || mainGraph.isSelectionEmpty();
      var exportType = (opts.pageVisible && targetGraph.pageVisible) ? 'page' : null;
      var theme = useLightTheme ? 'light' : null;

      var svg = targetGraph.getSvg(
        bgColor, scale, border, false, null, ignoreSel,
        null, null, null, null, null, theme, exportType,
        null, null, null, !!opts.grid
      );

      if (opts.shadows === true || (opts.shadows == null && targetGraph.shadowVisible)) {
        targetGraph.addSvgShadow(svg);
      }

      var size = getSvgSize(svg);
      return {
        svg: svg,
        w: size.w,
        h: size.h,
        bg: bgColor || '#ffffff',
        empty: (size.w <= 1 || size.h <= 1)
      };
    } catch (e) {
      var pf = targetGraph.pageFormat || { width: 827, height: 1169 };
      return {
        svg: null,
        w: pf.width || 827,
        h: pf.height || 1169,
        bg: '#ffffff',
        empty: true
      };
    } finally {
      mxUtils.lightDarkColorSupported = origLightDark;
      mxUtils.preferDarkColor = origPreferDark;
      if (!isCurrent && targetGraph != null && targetGraph.container != null &&
          targetGraph.container.parentNode != null) {
        targetGraph.container.parentNode.removeChild(targetGraph.container);
      }
    }
  }

  function convertSvgImagesAsync(editor, svg) {
    return new Promise(function(resolve) {
      if (svg == null || editor == null || typeof editor.convertImages !== 'function') {
        resolve(svg);
        return;
      }
      var settled = false;
      var finish = function(result) {
        if (!settled) {
          settled = true;
          resolve(result || svg);
        }
      };
      setTimeout(function() { finish(svg); }, 4000);
      try {
        editor.convertImages(svg, function(converted) {
          finish(converted);
        });
      } catch (e) {
        finish(svg);
      }
    });
  }

  function exportToNativePdf(editorUi, opts) {
    var filename = opts.filename;
    if (!filename) {
      var base = editorUi.getBaseFilename(!opts.currentPage);
      if (opts.includeXml && !/\.drawio$/i.test(base)) {
        base = base + '.drawio';
      }
      filename = base + '.pdf';
    } else if (!/\.pdf$/i.test(filename)) {
      filename = filename + '.pdf';
    }

    var embedXml = '';
    if (opts.includeXml) {
      try {
        embedXml = editorUi.getFileData(
          true, null, null, null, opts.ignoreSelection,
          opts.currentPage === false ? false : true,
          null, null, null, !Editor.defaultCompressed, true
        ) || '';
      } catch (e) {
        embedXml = '';
      }
    }

    try {
      editorUi.spinner.spin(document.body, mxResources.get('export'));

      var pages = editorUi.pages;
      var targetPages = [];
      var pageIndices = [];
      var totalPages = (pages != null && pages.length > 0) ? pages.length : 1;

      if (opts.currentPage === false && pages != null && pages.length > 1) {
        var i0 = 0;
        var imax = pages.length - 1;
        if (opts.pageRange != null) {
          if (typeof opts.pageRange.from === 'number') {
            i0 = Math.max(0, Math.min(pages.length - 1, opts.pageRange.from));
          }
          if (typeof opts.pageRange.to === 'number') {
            imax = Math.max(i0, Math.min(pages.length - 1, opts.pageRange.to));
          }
        }
        for (var i = i0; i <= imax; i++) {
          targetPages.push(pages[i]);
          pageIndices.push(i);
        }
      } else {
        var curIdx = (pages != null && editorUi.currentPage != null) ?
          editorUi.getPageIndex(editorUi.currentPage) : 0;
        targetPages.push(editorUi.currentPage || null);
        pageIndices.push(curIdx >= 0 ? curIdx : 0);
      }

      var rendered = [];
      var nonEmptyCount = 0;
      for (var p = 0; p < targetPages.length; p++) {
        var item = renderGraphPageToSvg(editorUi, targetPages[p], pageIndices[p], totalPages, opts);
        if (!item.empty) {
          nonEmptyCount++;
        }
        rendered.push(item);
      }

      if (nonEmptyCount === 0) {
        editorUi.spinner.stop();
        editorUi.handleError({ message: mxResources.get('drawingEmpty') });
        return;
      }

      // Convert external/relative <image> references to data URIs for every page.
      var chain = Promise.resolve();
      rendered.forEach(function(item, idx) {
        chain = chain.then(function() {
          return convertSvgImagesAsync(editorUi.editor, item.svg).then(function(svg2) {
            item.svg = svg2;
            if (svg2 != null) {
              var xml = mxUtils.getXml(svg2);
              item.xml = (rendered.length > 1) ? prefixSvgIds(xml, 'p' + idx + '_') : xml;
            } else {
              item.xml = '';
            }
          });
        });
      });

      chain.then(function() {
        var maxW = 0;
        var maxH = 0;
        for (var k = 0; k < rendered.length; k++) {
          if (rendered[k].w > maxW) { maxW = rendered[k].w; }
          if (rendered[k].h > maxH) { maxH = rendered[k].h; }
        }
        var pdfW = Math.max(100, Math.ceil(maxW));
        var pdfH = Math.max(100, Math.ceil(maxH));
        if (pdfW > MAX_PDF_PX || pdfH > MAX_PDF_PX) {
          var ratio = Math.min(MAX_PDF_PX / pdfW, MAX_PDF_PX / pdfH);
          pdfW = Math.max(100, Math.floor(pdfW * ratio));
          pdfH = Math.max(100, Math.floor(pdfH * ratio));
        }

        var pageDivs = [];
        for (var k2 = 0; k2 < rendered.length; k2++) {
          var bg = rendered[k2].bg || '#ffffff';
          pageDivs.push('<div class="pdf-page" style="background:' + bg + '">' +
            (rendered[k2].xml || '') + '</div>');
        }

        var isPrintMode = (opts.mode === 'print');
        var styleCss = isPrintMode ? (
          '@page{margin:8mm}' +
          'html,body{margin:0;padding:0;background:#ffffff}' +
          '.pdf-page{width:100vw;height:100vh;' +
          'display:flex;align-items:center;justify-content:center;' +
          'overflow:hidden;box-sizing:border-box;' +
          'page-break-after:always;break-after:page}' +
          '.pdf-page:last-child{page-break-after:auto;break-after:auto}' +
          '.pdf-page>svg{display:block;max-width:100%;max-height:100%;width:auto;height:auto}'
        ) : (
          '@page{size:' + pdfW + 'px ' + pdfH + 'px;margin:0}' +
          'html,body{margin:0;padding:0;background:#ffffff}' +
          '.pdf-page{width:' + pdfW + 'px;height:' + pdfH + 'px;' +
          'display:flex;align-items:center;justify-content:center;' +
          'overflow:hidden;box-sizing:border-box;' +
          'page-break-after:always;break-after:page}' +
          '.pdf-page:last-child{page-break-after:auto;break-after:auto}' +
          '.pdf-page>svg{display:block;max-width:100%;max-height:100%;height:auto}'
        );

        var html = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
          '<style>' + styleCss + '</style></head><body>' + pageDivs.join('') + '</body></html>';

        var apiMethod = isPrintMode ? 'printPdf' : 'exportPdf';
        return window.__ohosFileApi(apiMethod, {
          name: filename,
          html: html,
          width: pdfW,
          height: pdfH,
          xml: isPrintMode ? '' : embedXml
        });
      }).then(function() {
        editorUi.spinner.stop();
      }).catch(function(e) {
        editorUi.spinner.stop();
        if (e && e.name === 'AbortError') {
          return;
        }
        editorUi.handleError(e);
      });
    } catch (e) {
      editorUi.spinner.stop();
      editorUi.handleError(e);
    }
  }

  var origDownloadFile = EditorUi.prototype.downloadFile;
  EditorUi.prototype.downloadFile = function(format, uncompressed, addShadow, ignoreSelection,
      currentPage, pageVisible, transparent, scale, border, grid, includeXml, pageRange,
      margin, fit, sheetsAcross, sheetsDown, shadows, icons) {
    if (format !== 'pdf') {
      return origDownloadFile.apply(this, arguments);
    }
    var effectiveBorder = (margin != null && !isNaN(margin)) ? Number(margin) :
      ((border != null && !isNaN(border)) ? Number(border) : 10);
    exportToNativePdf(this, {
      ignoreSelection: ignoreSelection,
      currentPage: currentPage,
      pageVisible: pageVisible,
      transparent: transparent,
      scale: (scale != null && !isNaN(scale)) ? Number(scale) : 1,
      border: effectiveBorder,
      grid: grid,
      includeXml: !!includeXml,
      pageRange: pageRange,
      shadows: (shadows != null) ? shadows : addShadow
    });
  };

  // Expose native system print helper so the Print action (Ctrl+P / File -> Print)
  // renders the same clean single/multi-page diagram HTML and opens HarmonyOS PrintKit.
  window.__ohosPrintDiagram = function(editorUi, opts) {
    opts = opts || {};
    opts.mode = 'print';
    exportToNativePdf(editorUi, opts);
  };

  // Also intercept "File -> Export as -> Advanced... -> PDF" so it does not
  // POST to the placeholder EXPORT_URL (REPLACE_WITH_YOUR_IMAGE_SERVER).
  if (typeof ExportDialog !== 'undefined' && typeof ExportDialog.exportFile === 'function') {
    var origExportDialogFile = ExportDialog.exportFile;
    ExportDialog.exportFile = function(editorUi, name, format, bg, s, b, dpi, grid) {
      if (format === 'pdf') {
        editorUi.hideDialog();
        exportToNativePdf(editorUi, {
          filename: name,
          bg: (bg != null && bg !== 'none') ? bg : '#ffffff',
          transparent: (bg == null || bg === 'none'),
          scale: (s != null && !isNaN(s)) ? Number(s) : 1,
          border: (b != null && !isNaN(b)) ? Number(b) : 10,
          grid: !!grid,
          currentPage: true,
          pageVisible: false,
          ignoreSelection: true
        });
        return;
      }
      return origExportDialogFile.apply(this, arguments);
    };
  }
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

// Export -> PDF: this app is offline with no reachable /export server (EXPORT_URL
// is a placeholder in PreConfig.js), so the default PDF export POSTs to that
// server and comes back blank/white. Keep printPdfExport = false so the
// exportPdf action routes through downloadFile('pdf'), which is overridden in
// block 4b above to render single/multi-page SVG HTML and call ArkWeb's native
// createPdf through the file bridge.
(function() {
  if (typeof EditorUi !== 'undefined') {
    EditorUi.prototype.printPdfExport = false;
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
// - exportUrl/publishLink: require online app.diagrams.net links
// Also redirect Print (Ctrl+P / File -> Print) to local PDF export because
// single-window ArkWeb blocks window.open('') print previews.
(function() {
  if (typeof Editor !== 'undefined') {
    Editor.enableExportUrl = false;
  }
  if (typeof Menus !== 'undefined') {
    Menus.prototype.hiddenMenuItems = {
      'synchronize': true,
      'rename': true,
      'makeCopy': true,
      'share': true,
      'exportUrl': true,
      'publishLink': true
    };
  }
  var origInitPrint = App.prototype.init;
  App.prototype.init = function() {
    origInitPrint.apply(this, arguments);
    var self = this;
    try {
      var printAct = this.actions.get('print');
      if (printAct != null) {
        printAct.funct = function() {
          if (typeof window.__ohosPrintDiagram === 'function') {
            self.showPrintDialog(mxResources.get('print'), function(preview, args) {
              var pageCount = (self.pages != null) ? self.pages.length : 1;
              var noPages = self.pages == null || self.pages.length <= 1;
              var idx = self.getPageIndex(self.currentPage);
              var curPage = (idx != null) ? idx + 1 : 1;
              var pageRange = (!args.allPages && (args.pagesFrom != curPage || args.pagesTo != curPage)) ?
                { from: Math.max(0, Math.min(pageCount - 1, args.pagesFrom - 1)),
                  to: Math.max(0, Math.min(pageCount - 1, args.pagesTo - 1)) } : null;
              var onlyCurrent = noPages || (!args.allPages && args.pagesFrom == curPage && args.pagesTo == curPage);
              window.__ohosPrintDiagram(self, {
                ignoreSelection: !args.selection,
                currentPage: onlyCurrent,
                pageVisible: !args.crop,
                transparent: false,
                scale: (args.scale != null && !isNaN(args.scale)) ? Number(args.scale) : 1,
                border: (args.border != null && !isNaN(args.border)) ? Number(args.border) : 10,
                grid: !!args.grid,
                pageRange: pageRange,
                shadows: args.shadows
              });
            }, mxResources.get('print'));
          } else {
            var pdfAct = self.actions.get('exportPdf');
            if (pdfAct != null) {
              pdfAct.funct();
            }
          }
        };
      }
    } catch (e) {
      // ignore
    }
  };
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

  // When cold-launched via "Open With" (?extopen=1), suppress draw.io's async
  // checkDrafts/loadDraft/showSplash startup flow so an orphan IndexedDB draft
  // or blank default file ("未命名绘图.drawio") cannot race and overwrite the
  // real external file with an unsaved untitled diagram.
  var externalOpenActive = (typeof urlParams !== 'undefined' && urlParams['extopen'] == '1');
  if (typeof App.prototype.checkDrafts === 'function') {
    var origCheckDrafts = App.prototype.checkDrafts;
    App.prototype.checkDrafts = function() {
      if (externalOpenActive) {
        return;
      }
      return origCheckDrafts.apply(this, arguments);
    };
  }
  if (typeof App.prototype.loadDraft === 'function') {
    var origLoadDraft = App.prototype.loadDraft;
    App.prototype.loadDraft = function() {
      if (externalOpenActive) {
        return;
      }
      return origLoadDraft.apply(this, arguments);
    };
  }

  // Plain SVG compatibility: draw.io's openFileHandle throws "Not a diagram file"
  // on regular SVG vector files that lack a draw.io content="..." attribute.
  // Keep editable .drawio.svg on the native diagram path, and import plain SVGs
  // directly onto a canvas so "Open With" / "Open..." works seamlessly.
  if (typeof EditorUi !== 'undefined' && typeof EditorUi.prototype.openFileHandle === 'function') {
    var origOpenFileHandle = EditorUi.prototype.openFileHandle;
    EditorUi.prototype.openFileHandle = function(data, name, file, temp, fileHandle, editable, done) {
      if (typeof data === 'string' && name != null && /\.svg$/i.test(name)) {
        var isPlainSvg = false;
        try {
          var doc = mxUtils.parseXml(data);
          var root = doc != null ? doc.documentElement : null;
          if (root != null && root.nodeName != null && root.nodeName.toLowerCase() === 'svg') {
            var contentAttr = root.getAttribute('content');
            if (contentAttr == null || contentAttr.length === 0) {
              isPlainSvg = true;
            }
          }
        } catch (e) {
          // fall through to original handler
        }
        if (isPlainSvg && file != null && typeof this.importFiles === 'function') {
          this.spinner.stop();
          var targetName = name.replace(/\.svg$/i, '.drawio');
          if (this.getCurrentFile() == null) {
            this.fileLoaded(new LocalFile(this, this.emptyDiagramXml, targetName, true));
          }
          var selfUi = this;
          this.importFiles([file], 40, 40, this.maxImageSize, null, function() {
            if (done != null) { done(); }
          });
          // Keep current view centered on the imported SVG after layout settles
          setTimeout(function() {
            try {
              var g = selfUi.editor && selfUi.editor.graph;
              if (g != null && g.getSelectionCount() > 0) {
                g.scrollCellToVisible(g.getSelectionCell(), true);
              }
            } catch (e) { /* ignore */ }
          }, 200);
          return;
        }
      }
      return origOpenFileHandle.apply(this, arguments);
    };
  }

  // The "Open Recent" menu and external "Open With" calls editorUi.loadFile(id),
  // which resolves to App.prototype.loadFile (not EditorUi's) -- that one looks
  // the id up against cloud services and fails for native file:///content:// uris.
  // Intercept them here, build a native FileSystemFileHandle so Ctrl+S saves back
  // in place and the file is recorded in Open Recent, and load via loadFileSystemEntry.
  var origAppLoadFile = App.prototype.loadFile;
  App.prototype.loadFile = function(id, sameWindow, file, success, force) {
    if (id == null && file == null && externalOpenActive) {
      // Ignore startup's empty loadFile() fallback while external open is in flight.
      return;
    }
    if (typeof id === 'string' &&
        (id.indexOf('file://') === 0 || id.indexOf('content://') === 0) &&
        file == null) {
      externalOpenActive = true;
      var self = this;
      var name = 'drawing.drawio';
      try {
        var rawName = id.substring(id.lastIndexOf('/') + 1).split(/[?#]/)[0];
        if (rawName) {
          name = decodeURIComponent(rawName);
        }
      } catch (e) {
        // keep default name
      }
      var handle = (typeof window.__ohosMakeFileHandle === 'function') ?
        window.__ohosMakeFileHandle(id, name) : null;
      if (handle != null && typeof self.loadFileSystemEntry === 'function') {
        self.hideDialog();
        if (self.spinner != null) {
          self.spinner.spin(document.body, mxResources.get('loading'));
        }
        self.loadFileSystemEntry(handle, null, function(e) {
          if (self.spinner != null) {
            self.spinner.stop();
          }
          self.handleError(e, mxResources.get('errorLoadingFile'));
        });
        return;
      }
      window.__ohosFileApi('read', { uri: id }).then(function(data) {
        var bin = atob(data.content);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i);
        }
        var file2 = new File([bytes], name, { lastModified: Date.now() });
        self.hideDialog();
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




