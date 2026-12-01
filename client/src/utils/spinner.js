let spinnerRef = null;

export function setSpinnerRef(ref) {
  spinnerRef = ref;
}

export function showSpinner() {
  spinnerRef?.show();
}

export function hideSpinner() {
  spinnerRef?.hide();
}
