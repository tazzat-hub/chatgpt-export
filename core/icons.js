// Lucide icon file (lucide-static/icons/<name>.svg) → the inner SVG markup runtime.js draws.
const iconBody = (svg) => svg.replace(/<!--[\s\S]*?-->/g, '').replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s*\n\s*/g, '');
module.exports = { iconBody };
