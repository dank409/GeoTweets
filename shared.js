'use strict';

(function initGeoTweetsShared(root, factory) {
  const api = factory();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  root.GeoTweetsShared = Object.assign(root.GeoTweetsShared || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function createGeoTweetsShared() {
  function toSet(values) {
    if (values instanceof Set) return new Set(values);
    return new Set(Array.isArray(values) ? values : []);
  }

  function setCountrySelected(blockedCountries, country, isSelected) {
    const next = new Set(blockedCountries);
    if (isSelected) {
      next.add(country);
    } else {
      next.delete(country);
    }
    return [...next];
  }

  function setCountriesSelected(blockedCountries, countries, isSelected) {
    const next = new Set(blockedCountries);
    countries.forEach((country) => {
      if (isSelected) {
        next.add(country);
      } else {
        next.delete(country);
      }
    });
    return [...next];
  }

  function deriveContinentState({ continent, countries, blockedCountries, expandedContinents }) {
    const blocked = new Set(blockedCountries);
    const selectedInGroup = countries.filter((country) => blocked.has(country));
    const allSelected = countries.length > 0 && selectedInGroup.length === countries.length;
    const someSelected = selectedInGroup.length > 0 && !allSelected;
    const expanded = toSet(expandedContinents).has(continent);

    return {
      selectedInGroup,
      allSelected,
      someSelected,
      expanded
    };
  }

  function setContinentExpanded(expandedContinents, continent, isExpanded) {
    const next = toSet(expandedContinents);

    if (isExpanded) {
      next.add(continent);
    } else {
      next.delete(continent);
    }

    return next;
  }

  function applyBlockedState(target) {
    if (!target) return target;

    target.classList.remove('geotweets-hidden');
    target.classList.remove('geotweets-revealed');
    target.classList.add('geotweets-blocked');
    target.dataset.gtHidden = 'true';
    delete target.dataset.gtRevealed;
    return target;
  }

  function revealBlockedState(target) {
    if (!target) return target;

    target.classList.add('geotweets-revealed');
    target.dataset.gtRevealed = 'true';
    return target;
  }

  function clearBlockedState(target) {
    if (!target) return target;

    target.classList.remove('geotweets-hidden');
    target.classList.remove('geotweets-blocked');
    target.classList.remove('geotweets-revealed');
    delete target.dataset.gtHidden;
    delete target.dataset.gtRevealed;
    return target;
  }

  function getBadgeHost(nameNode) {
    return nameNode || null;
  }

  return {
    applyBlockedState,
    clearBlockedState,
    deriveContinentState,
    getBadgeHost,
    revealBlockedState,
    setContinentExpanded,
    setCountriesSelected,
    setCountrySelected
  };
});
