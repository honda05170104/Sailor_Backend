import express from 'express';
import auth from '../../middleware/auth.js';
import * as userController from '../controllers/user.controller.js';
import * as petController from '../controllers/pet.controller.js';

const router = express.Router();

router.post('/lineToken', userController.lineToken);
router.post('/lineLogin', userController.line);
router.get('/getUser', auth, userController.get);
router.get('/getTransaction', auth, userController.getTransactions);
router.get('/getVip', auth, userController.getVips);
router.get('/getCoupon', auth, userController.getCoupons);
router.post('/updateUser', auth, userController.update);
router.post('/updateTag', auth, userController.updateTags);
router.get('/getPets', auth, petController.list);
router.post('/addPet', auth, petController.uploadPetPhoto, petController.create);
router.post('/updatePet', auth, petController.uploadPetPhoto, petController.update);
router.post('/deletePet', auth, petController.remove);
router.post('/logout', auth, userController.logout);

export default router;
