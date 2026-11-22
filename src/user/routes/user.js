import express from 'express';
import auth from '../../middleware/auth.js';
import * as userController from '../controllers/user.controller.js';
import * as petController from '../controllers/pet.controller.js';

const router = express.Router();

router.post('/dev', userController.dev);
router.get('/', auth, userController.get);
router.post('/profile', auth, userController.update);
router.post('/avatar/line', auth, userController.syncLineAvatar);
router.get('/pets', auth, petController.list);
router.post('/pets', auth, petController.uploadPetPhoto, petController.create);
router.post('/pets/:id/delete', auth, petController.remove);
router.post('/pets/:id', auth, petController.uploadPetPhoto, petController.update);

export default router;
