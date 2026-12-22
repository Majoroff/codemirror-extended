<?php

/**
 * @package     Joomla.Plugin
 * @subpackage  System.CodeMirrorExtended
 *
 * @copyright   (C) 2026 joomla.center
 * @license     GNU General Public License version 2 or later
 */

namespace Joomla\Plugin\System\CodeMirrorExtended\Extension;

use Joomla\CMS\Document\HtmlDocument;
use Joomla\CMS\Event\Application\AfterRenderEvent;
use Joomla\CMS\Event\Application\BeforeCompileHeadEvent;
use Joomla\CMS\Language\Text;
use Joomla\CMS\Plugin\CMSPlugin;
use Joomla\CMS\Uri\Uri;
use Joomla\Event\SubscriberInterface;

\defined('_JEXEC') or die;

final class CodeMirrorExtended extends CMSPlugin implements SubscriberInterface
{
    protected $autoloadLanguage = true;

    private const VERSION = '1.0.12';

    public static function getSubscribedEvents(): array
    {
        return [
            'onBeforeCompileHead' => 'onBeforeCompileHead',
            'onAfterRender'       => 'onAfterRender',
        ];
    }

    public function onBeforeCompileHead(BeforeCompileHeadEvent $event): void
    {
        if (!$this->isEnabledForCurrentClient()) {
            return;
        }

        $document = $this->getApplication()->getDocument();

        if (!$document instanceof HtmlDocument) {
            return;
        }

        $assetManager = $document->getWebAssetManager();
        $assetManager
            ->registerAndUseStyle(
                'plg.system-codemirrorextended',
                'plg_system_codemirrorextended/css/codemirror-extended.css',
                ['version' => self::VERSION]
            )
            ->registerAndUseScript(
                'plg.system-codemirrorextended',
                'plg_system_codemirrorextended/js/codemirror-extended.js',
                ['version' => self::VERSION],
                ['type' => 'module'],
                ['core']
            );

        $indentSize = $this->getIndentSize();

        $document->addScriptOptions(
            'codemirrorextended',
            [
                'enableTab'            => (bool) $this->params->get('enable_tab', 1),
                'indentSize'           => $indentSize,
                'indentWithTabs'       => (bool) $this->params->get('indent_with_tabs', 0),
                'lineWrapping'         => (bool) $this->params->get('line_wrapping', 1),
                'showToolbar'          => (bool) $this->params->get('show_toolbar', 1),
                'enableGoToLine'        => (bool) $this->params->get('enable_go_to_line', 1),
                'enableSaveShortcut'   => (bool) $this->params->get('enable_save_shortcut', 1),
                'trackChanges'         => (bool) $this->params->get('track_changes', 1),
                'warnUnsaved'          => (bool) $this->params->get('warn_unsaved', 1),
                'fallbackStandardSave' => (bool) $this->params->get('fallback_standard_save', 1),
                'strings'              => $this->getStrings($indentSize),
            ]
        );
    }

    public function onAfterRender(AfterRenderEvent $event): void
    {
        if (!$this->isEnabledForCurrentClient()) {
            return;
        }

        $application = $this->getApplication();
        $body        = $application->getBody();

        if (!\is_string($body) || stripos($body, '<joomla-editor-codemirror') === false) {
            return;
        }

        $moduleUri = Uri::root(true)
            . '/media/plg_system_codemirrorextended/js/codemirror-extension.js?v=' . self::VERSION;
        $lineWrapping = (bool) $this->params->get('line_wrapping', 1);
        $showToolbar  = (bool) $this->params->get('show_toolbar', 1);
        $toolbarHtml  = $showToolbar ? $this->getToolbarHtml() : '';
        $input        = $application->getInput();
        $option       = $input->getCmd('option');
        $view         = $input->getCmd('view');
        $task         = $input->getCmd('task');
        $templateFileEditor = $option === 'com_templates'
            && ($view === 'template' || str_starts_with($task, 'template.'));

        $body = preg_replace_callback(
            '~<joomla-editor-codemirror\b([^>]*)>(.*?)</joomla-editor-codemirror>~is',
            static function (array $matches) use (
                $moduleUri,
                $lineWrapping,
                $showToolbar,
                $toolbarHtml,
                $templateFileEditor
            ): string {
                $attributes = $matches[1];
                $content    = $matches[2];

                if (self::isExcludedEditorMarkup($attributes, $content)) {
                    return $matches[0];
                }

                // Joomla registers the fullscreen keymap while the web component is
                // connecting. For the template source editor ensure F10 is already
                // present in the HTML before <joomla-editor-codemirror> initializes.
                if ($templateFileEditor) {
                    if (preg_match('/\sfs-combo=("|\')(.*?)\1/is', $attributes, $fsMatch, PREG_OFFSET_CAPTURE)) {
                        $attributes = substr_replace(
                            $attributes,
                            ' fs-combo="F10"',
                            $fsMatch[0][1],
                            strlen($fsMatch[0][0])
                        );
                    } else {
                        $attributes .= ' fs-combo="F10"';
                    }
                }

                if (preg_match('/\soptions=("|\')(.*?)\1/is', $attributes, $optionMatch, PREG_OFFSET_CAPTURE)) {
                    $decoded = html_entity_decode($optionMatch[2][0], ENT_QUOTES | ENT_HTML5, 'UTF-8');
                    $options = json_decode($decoded, true);

                    if (\is_array($options)) {
                        $options['customExtensions'] = \is_array($options['customExtensions'] ?? null)
                            ? $options['customExtensions']
                            : [];

                        $extension = [$moduleUri, ['codeMirrorExtended']];
                        $exists    = false;
                        $moduleBase = strtok($moduleUri, '?');

                        foreach ($options['customExtensions'] as $item) {
                            if (\is_array($item) && str_starts_with((string) ($item[0] ?? ''), (string) $moduleBase)) {
                                $exists = true;
                                break;
                            }
                        }

                        if (!$exists) {
                            $options['customExtensions'][] = $extension;
                        }

                        $json = json_encode(
                            $options,
                            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE
                        );

                        if ($json !== false) {
                            $encoded = htmlspecialchars($json, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
                            $replacement = ' options="' . $encoded . '"';
                            $attributes = substr_replace(
                                $attributes,
                                $replacement,
                                $optionMatch[0][1],
                                strlen($optionMatch[0][0])
                            );
                        }
                    }
                }

                $hostClasses = ['codemirrorextended', $lineWrapping ? 'codemirrorextended-wrap-enabled' : 'codemirrorextended-no-wrap'];

                if ($templateFileEditor) {
                    $hostClasses[] = 'codemirrorextended-template-file-editor';
                }

                if (preg_match('/\sclass=("|\')(.*?)\1/is', $attributes, $classMatch, PREG_OFFSET_CAPTURE)) {
                    $classes = preg_split('/\s+/', trim($classMatch[2][0])) ?: [];
                    $classes = array_values(array_unique(array_filter(array_merge($classes, $hostClasses))));
                    $classReplacement = ' class="'
                        . htmlspecialchars(implode(' ', $classes), ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
                        . '"';
                    $attributes = substr_replace(
                        $attributes,
                        $classReplacement,
                        $classMatch[0][1],
                        strlen($classMatch[0][0])
                    );
                } else {
                    $attributes .= ' class="' . implode(' ', $hostClasses) . '"';
                }

                if (stripos($attributes, 'data-codemirrorextended=') === false) {
                    $attributes .= ' data-codemirrorextended="1"';
                }

                if ($showToolbar && stripos($content, 'codemirrorextended-toolbar') === false) {
                    $content = $toolbarHtml . $content;
                }

                return '<joomla-editor-codemirror' . $attributes . '>'
                    . $content
                    . '</joomla-editor-codemirror>';
            },
            $body
        );

        if (!\is_string($body)) {
            return;
        }

        // Defensive fallback: if another extension changed the asset queue after
        // onBeforeCompileHead, make sure the toolbar controller and its styles
        // are still present in the final HTML response.
        $mediaBase = Uri::root(true) . '/media/plg_system_codemirrorextended';

        if (stripos($body, 'plg_system_codemirrorextended/css/codemirror-extended.css') === false) {
            $styleTag = '<link rel="stylesheet" href="' . $mediaBase
                . '/css/codemirror-extended.css?v=' . self::VERSION . '">';
            $body = preg_replace('/<\/head>/i', $styleTag . '</head>', $body, 1) ?? $body;
        }

        if (stripos($body, 'plg_system_codemirrorextended/js/codemirror-extended.js') === false) {
            $scriptTag = '<script type="module" src="' . $mediaBase
                . '/js/codemirror-extended.js?v=' . self::VERSION . '"></script>';
            $body = preg_replace('/<\/body>/i', $scriptTag . '</body>', $body, 1) ?? $body;
        }

        $application->setBody($body);
    }

    private static function isExcludedEditorMarkup(string $attributes, string $content): bool
    {
        $attributeText = html_entity_decode($attributes, ENT_QUOTES | ENT_HTML5, 'UTF-8');

        if (preg_match(
            '/data-codemirrorextended\s*=\s*(?:"(?:0|off|false)"|\'(?:0|off|false)\')/i',
            $attributeText
        )) {
            return true;
        }

        return false;
    }

    private function getToolbarHtml(): string
    {
        $indentSize = $this->getIndentSize();
        $strings    = $this->getStrings($indentSize);
        $checked    = (bool) $this->params->get('line_wrapping', 1) ? ' checked' : '';
        $indentText = (bool) $this->params->get('indent_with_tabs', 0)
            ? $strings['indentTabs']
            : $strings['indentSpaces'];
        $goToLineHtml = '';

        if ((bool) $this->params->get('enable_go_to_line', 1)) {
            $goToLineHtml = '<span class="codemirrorextended-goto">'
                . '<input type="number" min="1" step="1" inputmode="numeric"'
                . ' class="form-control form-control-sm codemirrorextended-goto-input"'
                . ' placeholder="'
                . htmlspecialchars($strings['goToLineLabel'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
                . '" aria-label="'
                . htmlspecialchars($strings['goToLineLabel'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
                . '">'
                . '<button type="button" class="btn btn-sm btn-secondary codemirrorextended-goto-button">'
                . htmlspecialchars($strings['goToLineButton'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
                . '</button>'
                . '</span>';
        }

        return '<div class="codemirrorextended-toolbar" data-codemirrorextended-toolbar="1">'
            . '<div class="codemirrorextended-toolbar__group">'
            . '<button type="button" class="btn btn-sm btn-primary codemirrorextended-save">'
            . htmlspecialchars($strings['save'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
            . '</button>'
            . '<label class="codemirrorextended-wrap">'
            . '<input type="checkbox" class="form-check-input codemirrorextended-wrap-input"' . $checked . '>'
            . '<span>' . htmlspecialchars($strings['wrapLines'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8') . '</span>'
            . '</label>'
            . '<span class="codemirrorextended-indent-info">'
            . htmlspecialchars($indentText, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
            . '</span>'
            . $goToLineHtml
            . '</div>'
            . '<span class="codemirrorextended-status codemirrorextended-status--saved" role="status" aria-live="polite">'
            . htmlspecialchars($strings['saved'], ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8')
            . '</span>'
            . '</div>';
    }

    private function getIndentSize(): int
    {
        $indentSize = (int) $this->params->get('indent_size', 4);

        return \in_array($indentSize, [2, 4, 8], true) ? $indentSize : 4;
    }

    private function getStrings(int $indentSize): array
    {
        return [
            'save'           => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_SAVE'),
            'wrapLines'      => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_WRAP_LINES'),
            'goToLineLabel'  => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_GOTO_LINE_LABEL'),
            'goToLineButton' => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_GOTO_LINE_BUTTON'),
            'saved'          => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_STATUS_SAVED'),
            'modified'       => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_STATUS_MODIFIED'),
            'saving'         => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_STATUS_SAVING'),
            'saveError'      => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_STATUS_ERROR'),
            'noSaveHandler'  => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_NO_SAVE_HANDLER'),
            'unsavedWarning' => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_UNSAVED_WARNING'),
            'indentSpaces'   => Text::sprintf('PLG_SYSTEM_CODEMIRROREXTENDED_INDENT_SPACES', $indentSize),
            'indentTabs'     => Text::_('PLG_SYSTEM_CODEMIRROREXTENDED_INDENT_TABS'),
        ];
    }

    private function isEnabledForCurrentClient(): bool
    {
        $application = $this->getApplication();

        if ($application->isClient('administrator')) {
            return (bool) $this->params->get('administrator', 1);
        }

        if ($application->isClient('site')) {
            return (bool) $this->params->get('site', 0);
        }

        return false;
    }
}
