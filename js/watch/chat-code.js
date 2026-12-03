export function showCode(field, button, value, status) {
  field.value = value;
  field.hidden = button.hidden = false;
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(value);
      status('Code copied. Send it to your friend.');
    } catch {
      field.focus();
      field.select();
      status('Copy the selected code and send it to your friend.');
    }
  };
}
