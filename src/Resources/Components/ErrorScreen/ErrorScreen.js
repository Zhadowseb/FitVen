// What a person sees when a screen fails while it is being drawn, instead of
// the app closing: that it went wrong, that their training is still there, and
// a button that draws the app again.
//
// Around the whole app, in index.js, and so outside every provider. It uses
// the plain t() and Colors, which need none.
import { Component } from "react";
import { View, useColorScheme } from "react-native";

import { t } from "@localization";
import { reportError } from "../../../Services/errorReportService";
import { Colors } from "../../GlobalStyling/colors";
import ThemedButton from "../../ThemedComponents/ThemedButton";
import ThemedText from "../../ThemedComponents/ThemedText";
import styles from "./ErrorScreenStyle";

function ErrorMessage({ onRetry }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View style={[styles.root, { backgroundColor: theme.background }]}>
      <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
        {t("common.unknownError")}
      </ThemedText>
      <ThemedText style={styles.body}>{t("common.errorScreen.body")}</ThemedText>
      <ThemedButton title={t("common.retry")} onPress={onRetry} fullWidth />
    </View>
  );
}

export default class ErrorScreen extends Component {
  state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  componentDidCatch(error) {
    reportError(error, "render");
  }

  render() {
    return this.state.hasFailed ? (
      <ErrorMessage onRetry={() => this.setState({ hasFailed: false })} />
    ) : (
      this.props.children
    );
  }
}
