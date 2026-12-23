import { jsPDF } from "jspdf";
import { sheetPage } from "./sheet-model.js";

const pointsPerMillimetre = 72 / 25.4;

export function sheetPdf(layout, image, title) {
  const pdf = new jsPDF({
    orientation: "landscape", unit: "mm", format: [sheetPage.width, sheetPage.height],
    precision: 7, compress: true, putOnlyUsedFonts: true
  });
  pdf.setProperties({ title });
  pdf.viewerPreferences({ PrintScaling: "None" });
  pdf.setLineJoin("round");
  for (const command of layout.commands) {
    if (command.type === "path") {
      pdf.setDrawColor(command.color);
      pdf.setLineWidth(command.weight);
      if (command.fill) pdf.setFillColor(command.fill);
      const [x, y] = command.points[0];
      const deltas = command.points.slice(1).map(([nextX, nextY], index) => [
        nextX - command.points[index][0], nextY - command.points[index][1]
      ]);
      pdf.lines(deltas, x, y, [1, 1], command.fill ? "FD" : "S", Boolean(command.closed));
    } else if (command.type === "image") {
      pdf.addImage(image, "JPEG", command.x, command.y, command.width, command.height);
    } else {
      pdf.setFont("helvetica", command.bold ? "bold" : "normal");
      pdf.setFontSize(command.size * pointsPerMillimetre);
      pdf.setTextColor(command.color);
      if (command.maxWidth) {
        const width = pdf.getTextWidth(command.text);
        if (width > command.maxWidth) pdf.setFontSize(pdf.getFontSize() * command.maxWidth / width);
      }
      if (command.angle === 90) {
        // Centre along the rotated baseline. jsPDF's built-in alignment offsets X
        // before rotating, which moves a vertical label sideways by half its width.
        const width = pdf.getTextWidth(command.text);
        const baselineOffset = .29 * pdf.getFontSize() / pointsPerMillimetre;
        pdf.text(command.text, command.x + baselineOffset, command.y + width / 2, { angle: 90 });
      } else {
        pdf.text(command.text, command.x, command.y, { align: command.align, baseline: "middle" });
      }
    }
  }
  return pdf.output("blob");
}
