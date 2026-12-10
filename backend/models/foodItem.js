const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  phone: { type: String, required: true },
  role: { 
    type: String, 
    enum: ['customer', 'seller', 'admin'], 
    default: 'customer' 
  },
  hostelTower: { type: String, default: '' },
  roomNumber: { type: String, default: '' },
  shopName: { type: String, default: '' },
  isApproved: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);