(() => {
  const sitemap = document.querySelector('.footer-sitemap');
  if (!sitemap) return;

  const mobile = window.matchMedia('(max-width: 679px)');
  let openGroup = null;
  const groups = Array.from(sitemap.querySelectorAll('.footer-group'), (group, index) => {
    const heading = group.querySelector('h3');
    const links = group.querySelector('ul');
    const label = document.createElement('span');
    const toggle = document.createElement('button');

    label.textContent = heading.textContent;
    links.id = 'footer-links-' + (index + 1);
    toggle.type = 'button';
    toggle.className = 'footer-toggle';
    toggle.textContent = label.textContent;
    toggle.setAttribute('aria-controls', links.id);
    heading.replaceChildren(label, toggle);

    toggle.addEventListener('click', () => {
      openGroup = openGroup === group ? null : group;
      render();
    });

    return {group, label, toggle, links};
  });

  function render() {
    sitemap.toggleAttribute('data-accordion', mobile.matches);
    for (const {group, label, toggle, links} of groups) {
      const expanded = group === openGroup;
      label.hidden = mobile.matches;
      toggle.hidden = !mobile.matches;
      toggle.setAttribute('aria-expanded', String(expanded));
      links.hidden = mobile.matches && !expanded;
    }
  }

  mobile.addEventListener('change', render);
  render();
})();
