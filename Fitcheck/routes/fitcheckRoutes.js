// Main FitCheck API routes (outfits, analysis, favourites, style journey).
const express = require("express");
const { createAnalyzeController } = require("../controllers/analyzeController");
const { createAverageAnalysisController } = require("../controllers/averageAnalysisController");
const { createSaveFavouritesController } = require("../controllers/saveFavouritesController");
const { createMyFitListController } = require("../controllers/myFitListController");
const { createFavouriteListController } = require("../controllers/favouriteListController");
const { createStyleJourneyController } = require("../controllers/styleJourneyController");

function createFitcheckRouter(dependencies) {
  const router = express.Router();
  const { sendMessageController } = require("../controllers/messageController");
  const { analyzeOutfit, getAnalysis, getPhoto, getStyleTips } = createAnalyzeController(dependencies);
  const getAverageAnalysis = createAverageAnalysisController(dependencies);
  const saveFavourites = createSaveFavouritesController(dependencies);
  const getMyFitList = createMyFitListController(dependencies);
  const getFavouriteList = createFavouriteListController(dependencies);
  const getStyleJourney = createStyleJourneyController(dependencies);

  router.post("/sendMessage", express.json(), sendMessageController);
  router.put("/saveFavourites", express.json(), saveFavourites);
  router.get("/getAverageAnalysis", getAverageAnalysis);
  router.get("/getMyFitList", getMyFitList);
  router.get("/getFavouriteList", getFavouriteList);
  router.get("/getStyleJourney", getStyleJourney);
  router.post("/analyze", analyzeOutfit); // Submit outfit photo → Gemini + ADK → Firestore
  router.get("/getOutfitAnalysis", getAnalysis);
  router.get("/outfits/:outfitId/photo", getPhoto);
  router.get("/outfits/:outfitId/style-tips", getStyleTips); // Fresh AI tips, not persisted

  return router;
}

module.exports = { createFitcheckRouter };
