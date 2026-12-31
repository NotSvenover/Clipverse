# Original chat in automatic edits

Clipverse checks a narrow set of English spoken reports and read-backs during ordinary automatic Twitch VOD and YouTube video edits. A report is an allegation by a viewer. The software makes no inference about whether a repost or follow really happened.

The scan runs locally using Windows PowerShell, Windows OCR and the existing media tools. It samples a small time window within the same retained cut, checks the upper left and upper right regions for a handle and the expected message, and discards the temporary contact sheet. No separate chat credentials or external recognition service are required. The saved project contains the crop, source time and layer settings. The actual words and badges come from the original frame.

In the editor, select **Chatbericht** to change its source time, crop, position, size, timing or fades. Disable or remove it like any other layer. The image is frozen so the next viewer never scrolls into the selected shot. Audio continues on the existing timeline. Always review the actual pixels including the visible handle before publishing.

A missing match leaves the picture alone. Private or protected projects, the fast live path, manually timed captions, conflicting picture layers, an active title and sources below 1280 × 720 are skipped. Windows OCR availability, the language pack, small or stylized text, a bright background, chat placement and fast scrolling affect coverage. No fallback card is generated. Existing exports remain untouched.

## Checks

Run node --test test/stream-chat.test.js and the existing layers, automatic-layers and stream-payoffs suites. For a local video check, create a fresh draft from an authorized recording and verify the saved source seek and crop against the original. Check that the line appears only during its response after montage gaps are removed and that the viewer can disable it in the editor.
