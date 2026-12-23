export function action(title: string, onPress: () => void, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = primary ? 'table-primary' : 'table-secondary';
  button.textContent = title;
  button.addEventListener('click', onPress);
  return button;
}
