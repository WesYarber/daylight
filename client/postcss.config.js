import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

/**
 * Lightweight PostCSS pass for iOS 12.5 Safari compatibility without affecting modern browsers:
 * 1. Expands `inset: v` (Safari 14.1+) into physical `top/right/bottom/left`
 * 2. Converts CSS Color Level 4 space-slash syntax `rgb(r g b / a)` -> `rgba(r, g, b, a)`
 */
const safari12CompatPlugin = () => ({
  postcssPlugin: 'safari12-compat',
  Declaration(decl) {
    if (decl.prop === 'inset') {
      const parts = decl.value.trim().split(/\s+/);
      const [t, r = t, b = t, l = r] = parts;
      decl.cloneBefore({ prop: 'top', value: t });
      decl.cloneBefore({ prop: 'right', value: r });
      decl.cloneBefore({ prop: 'bottom', value: b });
      decl.cloneBefore({ prop: 'left', value: l });
      decl.remove();
      return;
    }
    if (decl.prop === 'inset-inline') {
      const parts = decl.value.trim().split(/\s+/);
      const [l, r = l] = parts;
      decl.cloneBefore({ prop: 'left', value: l });
      decl.cloneBefore({ prop: 'right', value: r });
      decl.remove();
      return;
    }
    if (decl.prop === 'inset-block') {
      const parts = decl.value.trim().split(/\s+/);
      const [t, b = t] = parts;
      decl.cloneBefore({ prop: 'top', value: t });
      decl.cloneBefore({ prop: 'bottom', value: b });
      decl.remove();
      return;
    }
    if (decl.value && /rgb\(\s*\d+\s+\d+\s+\d+\s*\/\s*[^)]+\)/.test(decl.value)) {
      decl.value = decl.value.replace(
        /rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*([^)]+)\)/g,
        'rgba($1, $2, $3, $4)'
      );
    }
  }
});
safari12CompatPlugin.postcss = true;

export default {
  plugins: [
    tailwindcss(),
    autoprefixer({ overrideBrowserslist: ['iOS >= 12', 'Safari >= 12', 'defaults'] }),
    safari12CompatPlugin()
  ]
};
