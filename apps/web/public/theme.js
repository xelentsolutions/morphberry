// Applies the saved theme before first paint to avoid a flash. Dark unless the person chose light.
;(function () {
  var dark = localStorage.getItem('morphberry-theme') !== 'light'
  document.documentElement.classList.toggle('dark', dark)
})()
