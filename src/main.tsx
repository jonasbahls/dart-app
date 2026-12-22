import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { render } from 'preact';
import { watchUpdates } from './services/update';
import { App } from './ui/App';

watchUpdates();
render(<App />, document.getElementById('app')!);
