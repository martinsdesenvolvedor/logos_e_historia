/* Sugere o próximo número do artigo ao escolher o tema (editável pelo administrador). */
(function () {
  'use strict'
  document.addEventListener('DOMContentLoaded', function () {
    var theme = document.getElementById('id_theme')
    var number = document.getElementById('id_article_number')
    if (!theme || !number || !theme.dataset.nextNumberUrl) return
    var hint = document.createElement('div')
    hint.className = 'help'
    hint.id = 'article-number-hint'
    number.parentNode.appendChild(hint)
    var categoryBox = document.querySelector('.field-category_name .readonly')

    function sync(fillNumber) {
      if (!theme.value) { hint.textContent = ''; return }
      var url = theme.dataset.nextNumberUrl.replace(/\/0\/$/, '/' + encodeURIComponent(theme.value) + '/')
      fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json() })
        .then(function (data) {
          hint.textContent = 'Próximo número disponível neste tema: ' + data.next + '. Você pode informar outro número livre.'
          if (categoryBox) categoryBox.textContent = data.category
          // Só preenche se o campo estiver vazio ou ainda contiver uma sugestão anterior (nunca sobrescreve o que o administrador digitou).
          if (fillNumber && (number.value === '' || number.dataset.suggested === '1')) {
            number.value = data.next
            number.dataset.suggested = '1'
          }
        })
        .catch(function () { hint.textContent = '' })
    }

    number.addEventListener('input', function () { number.dataset.suggested = '0' })
    theme.addEventListener('change', function () { sync(true) })
    if (theme.value) sync(number.value === '')
  })
})()
