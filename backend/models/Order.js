const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  customerName: String,
  customerPhone: String,
  deliveryAddress: { type: String, required: true },
  items: [
    {
      foodId: { type: mongoose.Schema.Types.ObjectId, ref: 'FoodItem' },
      name: String,
      price: Number,
      quantity: Number,
      sellerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
    }
  ],
  totalAmount: { type: Number, required: true },
  paymentMethod: { 
    type: String, 
    enum: ['UPI_QR', 'COD'], 
    required: true 
  },
  // sparse: true allows multiple COD orders without UTR, while keeping UPI UTRs 100% unique
  utrNumber: { 
    type: String, 
    unique: true, 
    sparse: true 
  },
  paymentStatus: { 
    type: String, 
    enum: ['Verification Pending', 'Verified & Paid', 'COD Pending', 'COD Collected', 'Rejected (Invalid UTR)'], 
    default: 'Verification Pending' 
  },
  orderStatus: { 
    type: String, 
    enum: ['Pending Seller Approval', 'Order Confirmed', 'Preparing', 'On the Way', 'Delivered', 'Rejected by Seller'], 
    default: 'Pending Seller Approval' 
  }
}, { timestamps: true });

module.exports = mongoose.model('Order', orderSchema);