(function () {
  "use strict";

  const brief = 1;
  const rich = 2;
  const mostDetailed = 3;
  const defaults = Object.freeze({ language: "zh-CN", detail: rich });
  const key = "taggingPreferencesV2";
  const legacyKey = "taggingPreferences";

  function valid(value) {
    return !!value && (value.language === "zh-CN" || value.language === "en-US") &&
      Number.isInteger(value.detail) && value.detail >= brief && value.detail <= mostDetailed;
  }

  function normalize(value) {
    return valid(value) ? { language: value.language, detail: value.detail } : defaults;
  }

  function fromLegacy(value) {
    const levels = [brief, brief, rich, rich, mostDetailed];
    if (!Number.isInteger(value?.detail)) return defaults;
    return normalize({ language: value.language, detail: levels[value.detail - 1] });
  }

  const maxTagLength = 40;
  const tagging = Object.freeze({ defaults, brief, rich, mostDetailed, key, legacyKey, maxTagLength, valid, normalize, fromLegacy });
  if (typeof module === "object") module.exports = tagging;
  else window.tagging = tagging;
})();
