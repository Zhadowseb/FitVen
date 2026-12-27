import { registerRootComponent } from 'expo';

// Before App, so that an error while the app loads is seen too.
import './src/Services/errorReportStart';
import App from './App';
import ErrorScreen from './src/Resources/Components/ErrorScreen/ErrorScreen';

function Root() {
  return (
    <ErrorScreen>
      <App />
    </ErrorScreen>
  );
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(Root);
