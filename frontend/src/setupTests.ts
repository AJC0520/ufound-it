import '@testing-library/jest-dom/vitest'

// jsdom has <dialog> but not its methods. These do the part the tests rely
// on: the open attribute, and the close event that the real ones fire.
HTMLDialogElement.prototype.showModal = function showModal(
  this: HTMLDialogElement,
) {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
  if (!this.hasAttribute('open')) return
  this.removeAttribute('open')
  this.dispatchEvent(new Event('close'))
}
