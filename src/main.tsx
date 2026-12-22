import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { render } from 'preact';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);
