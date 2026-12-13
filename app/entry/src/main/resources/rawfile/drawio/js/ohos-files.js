/**
 * OhOS file bridge for draw.io:
 * Overrides showOpenFilePicker/showSaveFilePicker with a WebMessagePort-based
 * bridge to the HarmonyOS native side (DocumentViewPicker + fs with granted
 * Download/Documents/Desktop directory permissions).
 * Loaded from index.html right after bootstrap.js, before app.min.js, so that
 * EditorUi.nativeFileSupport sees the API as available.
 */
(function() {
  var pending = {};
  var seq = 0;
  var port = null;

  window.__ohosFileApi = function(method, params) {
    return new Promise(function(resolve, reject) {
      if (!port) {
        reject(new Error('file port not ready'));
        return;
      }
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      port.postMessage(JSON.stringify({ seq: id, method: method, params: params || {} }));
    });
  };

  window.__ohosSetPort = function(p) {
    port = p;
    // PostConfig.js's sendModified() reads window.__ohosPort to push the
    // modified state to native; expose the port there too.
    window.__ohosPort = p;
    p.onmessage = function(e) {
      var msg = null;
      try {
        msg = JSON.parse(e.data);
      } catch (err) {
        return;
      }
      var entry = pending[msg.seq];
      if (entry) {
        delete pending[msg.seq];
        if (msg.ok) {
          entry.resolve(msg.data);
        } else {
          var err = new Error(msg.error || 'file operation failed');
          if (msg.error === 'canceled') {
            err.name = 'AbortError';
          }
          entry.reject(err);
        }
      }
    };
  };

  window.addEventListener('message', function(e) {
    if (e.data === '__ohos_port' && e.ports && e.ports.length) {
      window.__ohosSetPort(e.ports[0]);
    }
  });

  function base64ToBytes(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function dataToBase64(data) {
    return new Promise(function(resolve, reject) {
      if (typeof data === 'string') {
        resolve(btoa(unescape(encodeURIComponent(data))));
      } else if (data instanceof Blob) {
        var reader = new FileReader();
        reader.onload = function() {
          var result = reader.result;
          resolve(String(result).substring(String(result).indexOf(',') + 1));
        };
        reader.onerror = reject;
        reader.readAsDataURL(data);
      } else if (data instanceof Uint8Array) {
        var bin = '';
        var chunk = 8192;
        for (var i = 0; i < data.length; i += chunk) {
          bin += String.fromCharCode.apply(null, data.subarray(i, i + chunk));
        }
        resolve(btoa(bin));
      } else {
        reject(new Error('unsupported write data type'));
      }
    });
  }

  function makeWritable(uri, afterClose) {
    return {
      write: function(data) {
        return dataToBase64(data).then(function(b64) {
          return window.__ohosFileApi('write', { uri: uri, content: b64 });
        });
      },
      close: function() {
        afterClose();
        return window.__ohosFileApi('close', { uri: uri });
      },
      abort: function() {
        return window.__ohosFileApi('close', { uri: uri });
      }
    };
  }

  function guessMimeType(name) {
    if (!name) {
      return '';
    }
    var lower = name.toLowerCase();
    if (/\.png$/.test(lower)) { return 'image/png'; }
    if (/\.jpe?g$/.test(lower)) { return 'image/jpeg'; }
    if (/\.svg$/.test(lower)) { return 'image/svg+xml'; }
    if (/\.pdf$/.test(lower)) { return 'application/pdf'; }
    if (/\.(drawio|xml)$/.test(lower)) { return 'application/xml'; }
    return '';
  }

  window.__ohosMakeFileHandle = function(uri, name) {
    var fileName = name || 'drawing.drawio';
    var lastModified = Date.now();
    return {
      name: fileName,
      uri: uri,
      kind: 'file',
      queryPermission: function() {
        return Promise.resolve('granted');
      },
      requestPermission: function() {
        return Promise.resolve('granted');
      },
      getFile: function() {
        return window.__ohosFileApi('read', { uri: uri }).then(function(data) {
          return new File([base64ToBytes(data.content)], fileName, {
            type: guessMimeType(fileName),
            lastModified: lastModified
          });
        });
      },
      createWritable: function() {
        return Promise.resolve(makeWritable(uri, function() {
          lastModified = Date.now();
        }));
      }
    };
  };

  window.showOpenFilePicker = function(opts) {
    return window.__ohosFileApi('open', {}).then(function(res) {
      return [window.__ohosMakeFileHandle(res.uri, res.name)];
    });
  };

  window.showSaveFilePicker = function(opts) {
    var suggested = (opts && opts.suggestedName) || 'drawing.drawio';
    return window.__ohosFileApi('save', { name: suggested }).then(function(res) {
      return window.__ohosMakeFileHandle(res.uri, res.name);
    });
  };
})();
