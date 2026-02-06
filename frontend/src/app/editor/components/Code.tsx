import Editor from "@monaco-editor/react";
import type { OnMount } from "@monaco-editor/react";
import { File } from "../utils/FileManager";
import { useTheme } from "../../../components/theme-provider";

interface CodeProps {
  selectedFile: File | undefined;
  onChange: (value: string | undefined) => void;
}

export const Code = ({ selectedFile, onChange }: CodeProps) => {
  const { theme } = useTheme();

  const resolvedTheme =
    theme === "system"
      ? typeof window !== "undefined" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : theme;

  const handleEditorDidMount: OnMount = (editor, monaco) => {
    monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: true,
      noSuggestionDiagnostics: true,
    });

    monaco.languages.typescript.javascriptDefaults.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSyntaxValidation: true,
      noSuggestionDiagnostics: true,
    });

    monaco.languages.html.htmlDefaults.setOptions({
      validate: false,
    } as any);

    monaco.languages.css.cssDefaults.setOptions({
      validate: false,
    } as any);

    monaco.languages.json.jsonDefaults.setDiagnosticsOptions({
      validate: false,
    });

    monaco.editor.defineTheme("no-errors-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: {
        "editorError.foreground": "#00000000",
        "editorError.background": "#00000000",
        "editorWarning.foreground": "#00000000",
        "editorWarning.background": "#00000000",
        "editorInfo.foreground": "#00000000",
        "editorInfo.background": "#00000000",
        "editorSquiggles.error": "#00000000",
        "editorSquiggles.warning": "#00000000",
        "editorSquiggles.info": "#00000000",
      },
    });

    monaco.editor.defineTheme("no-errors-light", {
      base: "vs",
      inherit: true,
      rules: [],
      colors: {
        "editorError.foreground": "#00000000",
        "editorError.background": "#00000000",
        "editorWarning.foreground": "#00000000",
        "editorWarning.background": "#00000000",
        "editorInfo.foreground": "#00000000",
        "editorInfo.background": "#00000000",
        "editorSquiggles.error": "#00000000",
        "editorSquiggles.warning": "#00000000",
        "editorSquiggles.info": "#00000000",
      },
    });

    monaco.editor.setTheme(
      resolvedTheme === "dark" ? "no-errors-dark" : "no-errors-light"
    );
  };

  if (!selectedFile) {
    return (
      <div className="flex-1 bg-white dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="text-gray-800 dark:text-gray-200 text-lg mb-2">
            No file selected
          </div>
          <div className="text-gray-500 dark:text-gray-500 text-sm">
            Select a file from the sidebar to start editing
          </div>
        </div>
      </div>
    );
  }

  let language = selectedFile.name.split(".").pop();

  if (language === "js" || language === "jsx") language = "javascript";
  else if (language === "ts" || language === "tsx") language = "typescript";

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="flex-1 p-2">
        <div className="w-full h-full rounded-lg overflow-hidden border border-neutral-200 dark:border-gray-700/50 bg-white dark:bg-transparent">
          <Editor
            height="100%"
            language={language}
            value={selectedFile.content}
            theme={resolvedTheme === "dark" ? "no-errors-dark" : "no-errors-light"}
            onChange={onChange}
            onMount={handleEditorDidMount}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              lineNumbers: "on",
              roundedSelection: false,
              scrollBeyondLastLine: false,
              automaticLayout: true,
              wordWrap: "on",
              tabSize: 2,
              insertSpaces: true,
              renderWhitespace: "selection",
              bracketPairColorization: { enabled: false },
              smoothScrolling: true,
              cursorBlinking: "smooth",
              folding: true,
              foldingHighlight: true,
              showFoldingControls: "mouseover",
              padding: { top: 16, bottom: 16 },
              fixedOverflowWidgets: true,
              scrollbar: {
                vertical: "visible",
                horizontal: "visible",
                verticalScrollbarSize: 14,
                horizontalScrollbarSize: 14,
              },
            }}
          />
        </div>
      </div>
    </div>
  );
};
